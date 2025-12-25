async function sendMessage() {
  if (!this.newMessage.trim() || !this.roomId) {
    console.warn('No message or roomId');
    return;
  }
  const msg = this.newMessage.trim();
  this.newMessage = '';
  try {
    const res = await fetch(`https://matrix.org/_matrix/client/r0/rooms/${encodeURIComponent(this.roomId)}/send/m.room.message`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.accessToken}`
      },
      body: JSON.stringify({ msgtype: 'm.text', body: msg })
    });
    const data = await res.json();
    if (data.event_id) {
      this.messages.push({ 
        id: data.event_id, 
        body: msg, 
        sender: this.userId,
        edited: false 
      });
    } else {
      console.error('Send failed:', data);
    }
  } catch (e) {
    console.error('Send message error:', e);
  }
}

async function fetchMessages() {
  if (!this.accessToken || !this.roomId) return;
  try {
    const url = this.lastSyncToken ?
      `https://matrix.org/_matrix/client/r0/sync?since=${this.lastSyncToken}&timeout=30000` :
      `https://matrix.org/_matrix/client/r0/sync?timeout=30000`;
    
    console.log('Fetching messages from:', url);
    const res = await fetch(url, {
      headers: { 'Authorization': `Bearer ${this.accessToken}` }
    });
    const data = await res.json();
    
    if (data.next_batch) {
      this.lastSyncToken = data.next_batch;
      
      if (data.rooms?.join?.[this.roomId]) {
        const roomData = data.rooms.join[this.roomId];
        console.log('Room timeline events:', roomData.timeline?.events);
        
        roomData.timeline?.events?.forEach(event => {
          if (event.type === 'm.room.message' && !this.messages.find(m => m.id === event.event_id)) {
            console.log('New message found:', event);
            
            const newMsg = {
              id: event.event_id,
              body: event.content.body,
              sender: event.sender,
              edited: false
            };
            this.messages.push(newMsg);

            // Сповіщення + звук
            if (event.sender !== this.userId) {
              console.log('Checking notification conditions...');
              console.log('Document hidden:', document.hidden);
              console.log('Current room:', this.roomId);
              console.log('Message sender:', event.sender);
              console.log('My user ID:', this.userId);
              
              // Сповіщуємо якщо вкладка не активна
              if (document.hidden) {
                console.log('Showing notification...');
                this.showDesktopNotification(event.sender, event.content.body);
                this.playNotificationSound();
              }
            }
          }
        });
      }
      
      if (data.rooms?.invite) {
        for (const [room] of Object.entries(data.rooms.invite)) {
          await this.joinRoom(room);
        }
      }
      await this.fetchRoomsWithNames();
    } else {
      console.warn('No next_batch in sync response:', data);
    }
  } catch (e) {
    console.error('Fetch messages error:', e);
  }
}

// Функції для редагування повідомлень
function startEdit(messageId, currentBody) {
  this.editMode = messageId;
  this.editText = currentBody;
  this.$nextTick(() => {
    const textarea = document.querySelector(`[x-show="editMode === '${messageId}'"] textarea`);
    if (textarea) textarea.focus();
  });
}

function cancelEdit() {
  this.editMode = null;
  this.editText = '';
}

async function saveEdit(messageId) {
  if (!this.editText.trim()) return;

  try {
    const res = await fetch(
      `https://matrix.org/_matrix/client/r0/rooms/${encodeURIComponent(this.roomId)}/send/m.room.message`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.accessToken}`
        },
        body: JSON.stringify({
          msgtype: 'm.text',
          body: this.editText.trim(),
          "m.new_content": {
            body: this.editText.trim(),
            msgtype: "m.text"
          },
          "m.relates_to": {
            rel_type: "m.replace",
            event_id: messageId
          }
        })
      }
    );

    const data = await res.json();
    if (data.event_id) {
      // Оновлюємо локально
      const msg = this.messages.find(m => m.id === messageId);
      if (msg) {
        msg.body = this.editText.trim();
        msg.edited = true;
      }

      this.cancelEdit();
    } else {
      alert('Помилка редагування: ' + (data.error || ''));
    }
  } catch (e) {
    console.error('Edit error:', e);
    alert('Помилка: ' + e.message);
  }
}

async function deleteMessage(messageId) {
  if (!confirm('Видалити повідомлення?')) return;

  try {
    const res = await fetch(
      `https://matrix.org/_matrix/client/r0/rooms/${encodeURIComponent(this.roomId)}/redact/${messageId}/${Date.now()}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.accessToken}`
        },
        body: JSON.stringify({})
      }
    );

    if (res.ok) {
      this.messages = this.messages.filter(m => m.id !== messageId);
    } else {
      const data = await res.json();
      alert('Не вдалося видалити: ' + (data.error || ''));
    }
  } catch (e) {
    console.error('Delete error:', e);
    alert('Помилка: ' + e.message);
  }
}

// Функції для сповіщень
function playNotificationSound() {
  try {
    const audio = new Audio('./assets/sound.mp3');
    audio.volume = 0.5;
    audio.play().catch(e => console.log('Sound blocked:', e));
  } catch (e) {
    console.error('Sound error:', e);
  }
}

function showDesktopNotification(sender, body) {
  console.log('Attempting to show notification...');
  
  // Перевіряємо дозвіл
  if (Notification.permission === 'default') {
    Notification.requestPermission().then(permission => {
      console.log('Notification permission granted:', permission);
      if (permission === 'granted') {
        this._createNotification(sender, body);
      }
    });
  } else if (Notification.permission === 'granted') {
    this._createNotification(sender, body);
  } else {
    console.log('Notification permission denied');
  }
}

// Допоміжна функція для створення сповіщення
function _createNotification(sender, body) {
  const title = sender === this.userId ? 'You' : sender.split(':')[0].substring(1);
  const options = {
    body: body.length > 100 ? body.substring(0, 97) + '...' : body,
    icon: './assets/messenger.png',
    tag: 'matrix-chat',
    renotify: true
  };

  try {
    const notification = new Notification(title, options);

    // Закриваємо через 5 сек
    setTimeout(() => notification.close(), 5000);

    // Клік по сповіщенню → фокус на вкладку
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
    
    console.log('Notification shown successfully');
  } catch (e) {
    console.error('Error creating notification:', e);
  }
}

// Функції для сповіщень
function playNotificationSound() {
  try {
    console.log('Playing notification sound...');
    const audio = new Audio('./assets/sound.mp3');
    audio.volume = 0.5;
    
    // Для Safari
    const playPromise = audio.play();
    if (playPromise !== undefined) {
      playPromise.catch(e => {
        console.log('Sound play was prevented:', e);
        // Автоплей заблоковано, можливо потрібна взаємодія користувача
      });
    }
  } catch (e) {
    console.error('Sound error:', e);
  }
}

function showDesktopNotification(sender, body) {
  console.log('Attempting to show notification in Safari...');
  console.log('Notification permission:', Notification.permission);
  
  // Для Safari - перевіряємо підтримку
  if (!('Notification' in window)) {
    console.log('This browser does not support notifications');
    return;
  }

  const showNotification = () => {
    const title = sender === this.userId ? 'You' : (sender.split(':')[0].substring(1) || 'Unknown User');
    const options = {
      body: body.length > 100 ? body.substring(0, 97) + '...' : body,
      icon: './assets/messenger.png',
      tag: 'matrix-chat',
      renotify: true
    };

    try {
      const notification = new Notification(title, options);
      console.log('Notification created successfully');

      // Закриваємо через 5 сек
      setTimeout(() => {
        notification.close();
        console.log('Notification closed');
      }, 5000);

      // Клік по сповіщенню → фокус на вкладку
      notification.onclick = () => {
        window.focus();
        notification.close();
        console.log('Notification clicked');
      };
      
    } catch (e) {
      console.error('Error creating notification:', e);
    }
  };

  // Перевіряємо дозвіл
  if (Notification.permission === 'granted') {
    showNotification();
  } else if (Notification.permission === 'default') {
    // У Safari потрібно запитувати дозвіл після взаємодії користувача
    console.log('Requesting notification permission...');
    Notification.requestPermission().then(permission => {
      console.log('Notification permission after request:', permission);
      if (permission === 'granted') {
        showNotification();
      }
    });
  } else {
    console.log('Notification permission denied');
  }
}

async function fetchMessages() {
  if (!this.accessToken || !this.roomId) return;
  try {
    const url = this.lastSyncToken ?
      `https://matrix.org/_matrix/client/r0/sync?since=${this.lastSyncToken}&timeout=30000` :
      `https://matrix.org/_matrix/client/r0/sync?timeout=30000`;
    
    console.log('Fetching messages from:', url);
    const res = await fetch(url, {
      headers: { 'Authorization': `Bearer ${this.accessToken}` }
    });
    const data = await res.json();
    
    if (data.next_batch) {
      this.lastSyncToken = data.next_batch;
      
      if (data.rooms?.join?.[this.roomId]) {
        const roomData = data.rooms.join[this.roomId];
        console.log('Room timeline events:', roomData.timeline?.events);
        
        roomData.timeline?.events?.forEach(event => {
          if (event.type === 'm.room.message' && !this.messages.find(m => m.id === event.event_id)) {
            console.log('New message found:', event);
            
            const newMsg = {
              id: event.event_id,
              body: event.content.body,
              sender: event.sender,
              edited: false
            };
            this.messages.push(newMsg);

            // Сповіщення + звук для НОВИХ повідомлень від інших користувачів
            if (event.sender !== this.userId) {
              console.log('New message from another user, checking notification conditions...');
              console.log('Document hidden:', document.hidden);
              console.log('Document has focus:', document.hasFocus);
              console.log('Message sender:', event.sender);
              console.log('My user ID:', this.userId);
              
              // Розширені умови для сповіщень
              const shouldNotify = 
                document.hidden || // Вкладка не видима
                !document.hasFocus() || // Вкладка не в фокусі
                this.roomId !== this.currentRoomId; // Не в поточній кімнаті
              
              console.log('Should notify:', shouldNotify);
              
              if (shouldNotify) {
                console.log('Showing notification for new message...');
                this.showDesktopNotification(event.sender, event.content.body);
                this.playNotificationSound();
              }
            }
          }
        });
      }
      
      if (data.rooms?.invite) {
        for (const [room] of Object.entries(data.rooms.invite)) {
          await this.joinRoom(room);
        }
      }
      await this.fetchRoomsWithNames();
    } else {
      console.warn('No next_batch in sync response:', data);
    }
  } catch (e) {
    console.error('Fetch messages error:', e);
  }
}

function showDesktopNotification(sender, body) {
  console.log('🔔 showDesktopNotification called with:', { sender, body });
  
  // Для Safari - перевіряємо підтримку
  if (!('Notification' in window)) {
    console.log('❌ This browser does not support notifications');
    return;
  }

  const showNotification = () => {
    // Краща обробка імені для сповіщення
    let title = 'New Message';
    if (sender && sender !== this.userId) {
      const username = sender.split(':')[0];
      title = username.startsWith('@') ? username.substring(1) : username;
    } else {
      title = 'You';
    }
    
    const options = {
      body: body.length > 50 ? body.substring(0, 47) + '...' : body,
      tag: 'matrix-chat',
      renotify: true,
      requireInteraction: false // Дозволяємо автоматичне закриття
    };

    // Додаємо іконку тільки якщо вона доступна
    try {
      options.icon = './assets/messenger.png';
    } catch (e) {
      console.log('Icon not available');
    }

    try {
      console.log('🔄 Creating notification with:', { title, body: options.body });
      
      const notification = new Notification(title, options);
      console.log('✅ Notification created successfully');

      // Закриваємо через 7 сек (трохи довше)
      setTimeout(() => {
        try {
          notification.close();
          console.log('📭 Notification closed automatically');
        } catch (e) {
          console.log('Notification already closed');
        }
      }, 7000);

      // Клік по сповіщенню → фокус на вкладку
      notification.onclick = () => {
        console.log('🖱️ Notification clicked');
        try {
          window.focus();
          notification.close();
        } catch (e) {
          console.log('Error focusing window');
        }
      };
      
      // Обробка помилок сповіщення
      notification.onerror = (error) => {
        console.error('❌ Notification error:', error);
      };
      
      // Додатково: логуємо стан сповіщення
      notification.onshow = () => {
        console.log('📢 Notification shown successfully!');
      };
      
    } catch (e) {
      console.error('❌ Error creating notification:', e);
      
      // Fallback: показуємо alert якщо сповіщення не працюють
      alert(`New message from ${title}: ${body}`);
    }
  };

  // Перевіряємо дозвіл
  console.log('📋 Current notification permission:', Notification.permission);
  
  if (Notification.permission === 'granted') {
    console.log('✅ Permission granted, showing notification');
    showNotification();
  } else if (Notification.permission === 'default') {
    console.log('🔄 Requesting notification permission...');
    // У Safari запитуємо дозвіл тільки при взаємодії
    const userInteracted = () => {
      Notification.requestPermission().then(permission => {
        console.log('📋 Notification permission after request:', permission);
        if (permission === 'granted') {
          showNotification();
        } else {
          console.log('❌ Notification permission denied by user');
          // Fallback для тесту
          alert(`New message: ${body}`);
        }
      }).catch(err => {
        console.error('❌ Error requesting notification permission:', err);
      });
    };
    
    // Для Safari: намагаємося викликати після мікротаску
    setTimeout(userInteracted, 100);
  } else {
    console.log('❌ Notification permission denied');
    // Fallback
    alert(`New message: ${body}`);
  }
}