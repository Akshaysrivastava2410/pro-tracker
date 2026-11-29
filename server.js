// Simple backend: serves the frontend + stores workout history in data.json
const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const FILE = path.join(__dirname, 'data.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const read = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return []; } };
const write = (d) => fs.writeFileSync(FILE, JSON.stringify(d, null, 2));

app.get('/api/sessions', (req, res) => res.json(read().reverse()));

app.post('/api/sessions', (req, res) => {
  const { exercise, reps, seconds, accuracy } = req.body || {};
  if (!exercise) return res.status(400).json({ error: 'exercise is required' });
  const rec = { id: Date.now(), date: new Date().toISOString(), exercise,
    reps: +reps || 0, seconds: +seconds || 0, accuracy: +accuracy || 0 };
  const all = read(); all.push(rec); write(all);
  res.status(201).json(rec);
});

app.delete('/api/sessions', (req, res) => { write([]); res.json({ ok: true }); });

app.listen(3000, () => console.log('PosePro running -> http://localhost:3000'));
