

class VoiceNoteApp {
  constructor() {
    this.notes = [];
    this.mediaRecorder = null;
    this.audioChunks = [];
    this.isRecording = false;
    this.recordingStartTime = 0;
    this.timerInterval = null;
    this.currentFilter = 'all';
    this.dbPromise = this.initIndexedDB();
    this.pendingSync = new Set();
    this.micSupported = false;
    this.micPermissionGranted = false;
    this.installPrompt = null;

    this.initializeElements();
    this.setupEventListeners();
    this.registerServiceWorker();
    this.loadNotes();
    this.setupOnlineOfflineHandlers();
    this.setupWebNotifications();
    this.checkMicrophoneSupport();
  }


  initializeElements() {
    this.recordBtn = document.getElementById('recordBtn');
    this.noteText = document.getElementById('noteText');
    this.addTextBtn = document.getElementById('addTextBtn');
    this.notesGrid = document.getElementById('notesGrid');
    this.statusMessage = document.getElementById('statusMessage');
    this.statusBadge = document.getElementById('statusBadge');
    this.statusDot = document.getElementById('statusDot');
    this.statusText = document.getElementById('statusText');
    this.timer = document.getElementById('timer');
    this.syncBtn = document.getElementById('syncBtn');
    this.installBtn = document.getElementById('installBtn');
    this.permissionWarning = document.getElementById('permissionWarning');
    this.filterButtons = document.querySelectorAll('.filter-btn');
    this.syncStatus = document.getElementById('syncStatus');
  }


  setupEventListeners() {
    this.recordBtn.addEventListener('click', () => this.toggleRecording());
    this.addTextBtn.addEventListener('click', () => this.addTextNote());
    this.noteText.addEventListener('keypress', (e) => {
      if (e.key === 'Enter' && e.ctrlKey) this.addTextNote();
    });
    this.syncBtn.addEventListener('click', () => this.manualSync());

    this.filterButtons.forEach(btn => {
      btn.addEventListener('click', (e) => {
        this.filterButtons.forEach(b => b.classList.remove('active'));
        e.target.classList.add('active');
        this.currentFilter = e.target.dataset.filter;
        this.renderNotes();
      });
    });


    this.installPrompt = null;
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.installPrompt = e;
      this.installBtn.classList.add('visible');
    });

    this.installBtn.addEventListener('click', async () => {
      if (!this.installPrompt) {
        this.showMessage('Instalacija nije dostupna', 'error');
        return;
      }
      
      this.installPrompt.prompt();
      const { outcome } = await this.installPrompt.userChoice;
      
      if (outcome === 'accepted') {
        this.showMessage('Aplikacija je uspješno instalirana!', 'success');
      }
      
      this.installPrompt = null;
      this.installBtn.classList.remove('visible');
    });

    window.addEventListener('appinstalled', () => {
      console.log('Aplikacija je instalirana');
      this.showMessage('Aplikacija instalirana! Sada je možete koristiti offline.', 'success');
    });
  }

  
  checkMicrophoneSupport() {
    const audioContext = window.AudioContext || window.webkitAudioContext;
    this.micSupported = !!(
      navigator.mediaDevices &&
      navigator.mediaDevices.getUserMedia &&
      audioContext
    );

    if (!this.micSupported) {
      this.recordBtn.disabled = true;
      this.showMessage('Mikrofon nije podržan. Koristite tekstualni unos.', 'error');
    } else {
   
      this.requestMicrophonePermission();
    }
  }


  requestMicrophonePermission() {
    navigator.mediaDevices.getUserMedia({ audio: true })
      .then(stream => {
        this.micPermissionGranted = true;
        this.recordBtn.disabled = false;
    
        stream.getTracks().forEach(track => track.stop());
      })
      .catch(error => {
        console.warn('Microphone permission denied:', error);
        this.micPermissionGranted = false;
        this.recordBtn.disabled = true;
        this.permissionWarning.classList.add('show');
        this.showMessage('Pristup mikrofonu odbijen. Još uvijek možete pisati bilješke.', 'error');
      });
  }


  initIndexedDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open('VoiceNotesDB', 1);

      request.onerror = () => reject(request.error);

      request.onupgradeneeded = (e) => {
        const db = e.target.result;
        
      
        if (!db.objectStoreNames.contains('notes')) {
          const notesStore = db.createObjectStore('notes', { keyPath: 'id' });
          notesStore.createIndex('createdAt', 'createdAt', { unique: false });
        }

       
        if (!db.objectStoreNames.contains('pendingNotes')) {
          db.createObjectStore('pendingNotes', { keyPath: 'id' });
        }
      };

      request.onsuccess = () => resolve(request.result);
    });
  }


  async toggleRecording() {
    if (!this.micSupported || !this.micPermissionGranted) {
      this.showMessage('Mikrofon nije dostupan. Koristite tekstualni unos.', 'error');
      return;
    }

    if (this.isRecording) {
      await this.stopRecording();
    } else {
      await this.startRecording();
    }
  }


  async startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.mediaRecorder = new MediaRecorder(stream);
      this.audioChunks = [];
      this.isRecording = true;
      this.recordingStartTime = Date.now();

      this.recordBtn.classList.add('recording');
      this.recordBtn.textContent = '⏹️ Zaustavi Snimanje';
      this.timer.style.display = 'block';


      this.timerInterval = setInterval(() => {
        const elapsed = Math.floor((Date.now() - this.recordingStartTime) / 1000);
        const minutes = Math.floor(elapsed / 60);
        const seconds = elapsed % 60;
        this.timer.textContent = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
      }, 100);

      this.mediaRecorder.ondataavailable = (event) => {
        this.audioChunks.push(event.data);
      };

      this.mediaRecorder.start();
    } catch (error) {
      console.error('Error accessing microphone:', error);
      this.showMessage('Ne mogu pristupiti mikrofonu', 'error');
      this.isRecording = false;
    }
  }


  async stopRecording() {
    if (!this.mediaRecorder) return;

    this.mediaRecorder.stop();
    this.isRecording = false;
    clearInterval(this.timerInterval);

    this.recordBtn.classList.remove('recording');
    this.recordBtn.textContent = '🎙️ Započni Snimanje';
    this.timer.style.display = 'none';

    this.mediaRecorder.onstop = async () => {
      const audioBlob = new Blob(this.audioChunks, { type: 'audio/wav' });
      const audioUrl = URL.createObjectURL(audioBlob);


      const reader = new FileReader();
      reader.readAsDataURL(audioBlob);
      reader.onload = async () => {
        await this.saveNote(
          `Glasovna Bilješka - ${new Date().toLocaleString()}`,
          '',
          reader.result
        );
        this.audioChunks = [];
      };
    };


    this.mediaRecorder.stream.getTracks().forEach(track => track.stop());
  }


  async addTextNote() {
    const text = this.noteText.value.trim();
    if (!text) {
      this.showMessage('Molim unesite neki tekst', 'error');
      return;
    }

    await this.saveNote(`Bilješka - ${new Date().toLocaleString()}`, text, null);
    this.noteText.value = '';
  }


  async saveNote(title, text, audioData) {
    const note = {
      id: this.generateId(),
      title,
      text,
      audioData,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

 
    await this.saveToIndexedDB(note);

    if (navigator.onLine) {

      await this.syncNote(note);
    } else {

      await this.markAsPending(note);
      this.showMessage('Bilješka spremljena offline. Sinkronizira se kada budete online.', 'info');
    }

    this.loadNotes();
  }


  async saveToIndexedDB(note) {
    const db = await this.dbPromise;
    const transaction = db.transaction(['notes'], 'readwrite');
    const store = transaction.objectStore('notes');
    store.put(note);
  }


  async markAsPending(note) {
    const db = await this.dbPromise;
    const transaction = db.transaction(['pendingNotes'], 'readwrite');
    const store = transaction.objectStore('pendingNotes');
    store.put(note);
  }


  async syncNote(note) {
    try {
      const response = await fetch('/api/notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: note.title,
          text: note.text,
          audioData: note.audioData
        })
      });

      if (response.ok) {
        const result = await response.json();
        if (result.success) {
          this.showMessage('Bilješka sinkronizirana uspješno', 'success');

          await this.removeFromPending(note.id);
          return true;
        }
      }
    } catch (error) {
      console.error('Error syncing note:', error);
    }
    return false;
  }


  async removeFromPending(noteId) {
    const db = await this.dbPromise;
    const transaction = db.transaction(['pendingNotes'], 'readwrite');
    const store = transaction.objectStore('pendingNotes');
    store.delete(noteId);
  }


  async manualSync() {
    if (!navigator.onLine) {
      this.showMessage('Ste offline. Sinkronizacija će se izvršiti kada se vratite online.', 'error');
      return;
    }

    this.showMessage('Sinkronizacija bilješki...', 'info');
    this.syncBtn.disabled = true;

    try {

      const db = await this.dbPromise;
      const transaction = db.transaction(['pendingNotes'], 'readonly');
      const store = transaction.objectStore('pendingNotes');
      const pendingNotes = await new Promise((resolve) => {
        const request = store.getAll();
        request.onsuccess = () => resolve(request.result);
      });

      let syncedCount = 0;
      for (const note of pendingNotes) {
        const success = await this.syncNote(note);
        if (success) syncedCount++;
      }

      if (syncedCount > 0) {
        this.showMessage(`Sinkrinizirano ${syncedCount} bilješke!`, 'success');

        if ('serviceWorker' in navigator && 'SyncManager' in window) {
          try {
            const registration = await navigator.serviceWorker.ready;
            await registration.sync.register('sync-notes');
          } catch (err) {
            console.warn('Background sync not available:', err);
          }
        }
      } else {
        this.showMessage('Sve bilješke su već sinkronizirane', 'info');
      }

      this.loadNotes();
    } catch (error) {
      console.error('Sync error:', error);
      this.showMessage('Greška pri sinkronizaciji bilješki', 'error');
    } finally {
      this.syncBtn.disabled = false;
    }
  }


  async loadNotes() {
    const db = await this.dbPromise;
    const transaction = db.transaction(['notes'], 'readonly');
    const store = transaction.objectStore('notes');

    return new Promise((resolve) => {
      const request = store.getAll();
      request.onsuccess = () => {
        this.notes = request.result.sort((a, b) => 
          new Date(b.createdAt) - new Date(a.createdAt)
        );
        this.renderNotes();
        resolve();
      };
    });
  }

  renderNotes() {
    const filtered = this.notes.filter(note => {
      if (this.currentFilter === 'voice') return note.audioData;
      if (this.currentFilter === 'text') return !note.audioData;
      return true;
    });

    if (filtered.length === 0) {
      this.notesGrid.innerHTML = `
        <div class="empty-state">
          <svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
            <circle cx="50" cy="50" r="40" stroke="currentColor" stroke-width="2" fill="none"/>
            <path d="M 50 30 Q 50 35 55 40 Q 50 45 45 40 Q 50 35 50 30" stroke="currentColor" stroke-width="2" fill="currentColor"/>
            <path d="M 50 45 L 50 65" stroke="currentColor" stroke-width="2"/>
            <path d="M 50 65 L 40 60" stroke="currentColor" stroke-width="2"/>
            <path d="M 50 65 L 60 60" stroke="currentColor" stroke-width="2"/>
          </svg>
          <h3>Nema bilješki</h3>
          <p>Snimiš vašu prvu glasovnu bilješku ili napišite novu bilješku da započnete!</p>
        </div>
      `;
      return;
    }

    this.notesGrid.innerHTML = filtered.map(note => `
      <div class="note-card">
        <div class="note-header">
          <h3 class="note-title">${this.escapeHtml(note.title)}</h3>
          <span class="note-date">${new Date(note.createdAt).toLocaleDateString()}</span>
        </div>
        
        ${note.audioData ? `
          <audio controls class="audio-player">
            <source src="${note.audioData}" type="audio/wav">
            Vaš preglednik ne podržava audio element.
          </audio>
        ` : ''}
        
        <div class="note-content">${this.escapeHtml(note.text)}</div>
        
        <div class="note-actions">
          ${note.audioData ? `<button class="btn btn-secondary" onclick="app.downloadAudio('${note.id}', '${note.title}')">📥 Preuzmi</button>` : ''}
          <button class="btn btn-danger" onclick="app.deleteNote('${note.id}')">🗑️ Obriši</button>
        </div>
      </div>
    `).join('');
  }


  async deleteNote(id) {
    if (confirm('Jeste li sigurni da želite obrisati ovu bilješku?')) {
      const db = await this.dbPromise;
      const transaction = db.transaction(['notes', 'pendingNotes'], 'readwrite');
      
      transaction.objectStore('notes').delete(id);
      transaction.objectStore('pendingNotes').delete(id);


      if (navigator.onLine) {
        try {
          await fetch(`/api/notes/${id}`, { method: 'DELETE' });
        } catch (err) {
          console.warn('Could not delete from server:', err);
        }
      }

      this.showMessage('Bilješka obrisana', 'success');
      await this.loadNotes();
    }
  }


  downloadAudio(id, title) {
    const note = this.notes.find(n => n.id === id);
    if (note && note.audioData) {
      const link = document.createElement('a');
      link.href = note.audioData;
      link.download = `${title}.wav`;
      link.click();
    }
  }


  async registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      try {
        const registration = await navigator.serviceWorker.register('/sw.js', {
          scope: '/'
        });
        console.log('Service Worker registriran:', registration);


        if ('periodicSync' in registration) {
          try {
            await registration.periodicSync.register('sync-notes', {
              minInterval: 60 * 1000 
            });
            console.log('Periodični sync registriran');
          } catch (err) {
          }
        }
      } catch (error) {
        console.error('Service Worker registration failed:', error);
      }
    }
  }


  setupOnlineOfflineHandlers() {
    window.addEventListener('online', () => {
      this.updateOnlineStatus(true);
      this.showMessage('Back online! Syncing notes...', 'success');
      this.manualSync();
    });

    window.addEventListener('offline', () => {
      this.updateOnlineStatus(false);
      this.showMessage('Ste offline. Bilješke će se sinkronizirati kada se vratite online.', 'error');
    });

    this.updateOnlineStatus(navigator.onLine);
  }


  updateOnlineStatus(isOnline) {
    if (isOnline) {
      this.statusDot.textContent = '●';
      this.statusDot.style.color = '#4CAF50';
      this.statusText.textContent = 'Online';
      this.statusBadge.className = 'status-badge status-online';
    } else {
      this.statusDot.textContent = '●';
      this.statusDot.style.color = '#f44336';
      this.statusText.textContent = 'Offline';
      this.statusBadge.className = 'status-badge status-offline';
    }
  }

 
  setupWebNotifications() {
    if ('Notification' in window && 'serviceWorker' in navigator) {
      if (Notification.permission === 'granted') {
      } else if (Notification.permission !== 'denied') {
        Notification.requestPermission().then(permission => {
          if (permission === 'granted') {
            console.log('Notifikacije odobrene');
          }
        });
      }
    }
  }


  showMessage(text, type = 'info') {
    this.statusMessage.textContent = text;
    this.statusMessage.className = `status-message show ${type}`;

    setTimeout(() => {
      this.statusMessage.classList.remove('show');
    }, 3000);
  }


  generateId() {
    return `note-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
  }


  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }
}


document.addEventListener('DOMContentLoaded', () => {
  window.app = new VoiceNoteApp();
});


document.addEventListener('visibilitychange', () => {
  if (document.hidden && window.app && window.app.isRecording) {
    window.app.stopRecording();
    window.app.showMessage('Snimanje zaustavljen - tab je sakriven', 'info');
  }
});
