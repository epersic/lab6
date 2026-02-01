const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');

const app = express();
const PORT = process.env.PORT || 3000;


app.use(cors());
app.use(bodyParser.json({ limit: '50mb' }));
app.use(bodyParser.urlencoded({ limit: '50mb', extended: true }));
app.use(express.static('public'));


let notes = [];
const notesFile = path.join(__dirname, 'notes.json');


function loadNotes() {
  try {
    if (fs.existsSync(notesFile)) {
      const data = fs.readFileSync(notesFile, 'utf8');
      notes = JSON.parse(data);
    }
  } catch (err) {
    console.error('Greška pri učitavanju bilješki:', err);
    notes = [];
  }
}


function saveNotes() {
  try {
    fs.writeFileSync(notesFile, JSON.stringify(notes, null, 2));
  } catch (err) {
    console.error('Greška pri spremanju bilješki:', err);
  }
}

loadNotes();



app.get('/api/notes', (req, res) => {
  res.json({
    success: true,
    data: notes
  });
});

app.get('/api/notes/:id', (req, res) => {
  const note = notes.find(n => n.id === req.params.id);
  if (!note) {
    return res.status(404).json({ success: false, error: 'Bilje\u0161ka nije prona\u0111ena' });
  }
  res.json({ success: true, data: note });
});


app.post('/api/notes', (req, res) => {
  const { text, audioData, title } = req.body;

  if (!text && !audioData) {
    return res.status(400).json({ success: false, error: 'Tekst ili audio podaci su obavezni' });
  }

  const note = {
    id: uuidv4(),
    title: title || 'Glasovna Bilješka',
    text: text || '',
    audioData: audioData || null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };

  notes.push(note);
  saveNotes();

  res.status(201).json({ success: true, data: note });
});


app.put('/api/notes/:id', (req, res) => {
  const note = notes.find(n => n.id === req.params.id);

  if (!note) {
    return res.status(404).json({ success: false, error: 'Bilje\u0161ka nije prona\u0111ena' });
  }

  const { text, audioData, title } = req.body;

  if (text !== undefined) note.text = text;
  if (audioData !== undefined) note.audioData = audioData;
  if (title !== undefined) note.title = title;

  note.updatedAt = new Date().toISOString();

  saveNotes();

  res.json({ success: true, data: note });
});


app.delete('/api/notes/:id', (req, res) => {
  const index = notes.findIndex(n => n.id === req.params.id);

  if (index === -1) {
    return res.status(404).json({ success: false, error: 'Note not found' });
  }

  const deletedNote = notes.splice(index, 1);

  saveNotes();

  res.json({ success: true, message: 'Bilješka obrisana', data: deletedNote[0] });
});


app.get('/api/health', (req, res) => {
  res.json({ success: true, message: 'Server radi' });
});


app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});


app.use((err, req, res, next) => {
  console.error('Error:', err);
  res.status(500).json({ success: false, error: 'Unutarnja greška servera' });
});

app.listen(PORT, () => {
  console.log(`Server je pokrenut na http://localhost:${PORT}`);
  console.log('Pritisnite Ctrl+C za zaustavljivanje servera');
});

module.exports = app;
