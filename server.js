const express = require('express');
const Database = require('better-sqlite3');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = 4001;

// Ensure data directory exists
const dataDir = path.join(__dirname, 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

// Initialize SQLite database in data directory
const dbPath = path.join(dataDir, 'state-tracker.db');
const db = new Database(dbPath);
console.log(`📊 Database location: ${dbPath}`);

// Create tables if they don't exist
// First check if we need to migrate old schema
const tableInfo = db.prepare("PRAGMA table_info(state_visits)").all();
const hasRegionColumn = tableInfo.some(col => col.name === 'region');

if (!hasRegionColumn && tableInfo.length > 0) {
  // Migration needed - old schema exists without region column
  console.log('📦 Migrating database to support regions...');

  // Create new table with region support
  db.exec(`
    CREATE TABLE state_visits_new (
      region TEXT NOT NULL DEFAULT 'us',
      state_id TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (region, state_id)
    )
  `);

  // Copy existing data with 'us' as the default region
  db.exec(`
    INSERT INTO state_visits_new (region, state_id, status, updated_at)
    SELECT 'us', state_id, status, updated_at
    FROM state_visits
  `);

  // Drop old table and rename new one
  db.exec('DROP TABLE state_visits');
  db.exec('ALTER TABLE state_visits_new RENAME TO state_visits');

  console.log('✅ Migration complete!');
} else if (tableInfo.length === 0) {
  // No table exists yet, create it with the new schema
  db.exec(`
    CREATE TABLE IF NOT EXISTS state_visits (
      region TEXT NOT NULL DEFAULT 'us',
      state_id TEXT NOT NULL,
      status TEXT NOT NULL,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (region, state_id)
    )
  `);
}

// Month/year a place was crossed off together ('YYYY-MM', or 'YYYY' if the month is unknown)
if (!db.prepare('PRAGMA table_info(state_visits)').all().some(col => col.name === 'together_date')) {
  db.exec('ALTER TABLE state_visits ADD COLUMN together_date TEXT');
  console.log('📅 Added together_date column');
}

db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// API Routes

// Get all state data
app.get('/api/states', (req, res) => {
  try {
    const region = req.query.region || 'us';
    const stmt = db.prepare('SELECT state_id, status FROM state_visits WHERE region = ?');
    const rows = stmt.all(region);

    const stateData = {};
    rows.forEach(row => {
      stateData[row.state_id] = row.status;
    });

    res.json(stateData);
  } catch (error) {
    console.error('Error fetching states:', error);
    res.status(500).json({ error: 'Failed to fetch state data' });
  }
});

// Get together dates for a region: { id: 'YYYY-MM' | 'YYYY' }
app.get('/api/dates', (req, res) => {
  try {
    const region = req.query.region || 'us';
    const rows = db.prepare(
      'SELECT state_id, together_date FROM state_visits WHERE region = ? AND together_date IS NOT NULL'
    ).all(region);
    const dates = {};
    rows.forEach(row => { dates[row.state_id] = row.together_date; });
    res.json(dates);
  } catch (error) {
    console.error('Error fetching dates:', error);
    res.status(500).json({ error: 'Failed to fetch dates' });
  }
});

// Update a single state
// Optional body.date: 'YYYY-MM' | 'YYYY' sets it, null clears it, omitted keeps it.
// Dates only exist for 'together'; any other status clears the date.
app.post('/api/states/:stateId', (req, res) => {
  try {
    const { stateId } = req.params;
    const { status, region = 'us' } = req.body;
    const hasDate = Object.prototype.hasOwnProperty.call(req.body, 'date');
    const date = hasDate ? req.body.date : undefined;

    if (!status) {
      return res.status(400).json({ error: 'Status is required' });
    }
    if (hasDate && date !== null && !/^\d{4}(-(0[1-9]|1[0-2]))?$/.test(date)) {
      return res.status(400).json({ error: 'Date must be YYYY-MM or YYYY' });
    }

    const stmt = db.prepare(`
      INSERT INTO state_visits (region, state_id, status, together_date, updated_at)
      VALUES (@region, @stateId, @status, CASE WHEN @status = 'together' THEN @date END, CURRENT_TIMESTAMP)
      ON CONFLICT(region, state_id) DO UPDATE SET
        status = excluded.status,
        together_date = CASE
          WHEN excluded.status != 'together' THEN NULL
          WHEN @hasDate THEN @date
          ELSE state_visits.together_date
        END,
        updated_at = CURRENT_TIMESTAMP
    `);

    stmt.run({ region, stateId, status, date: date ?? null, hasDate: hasDate ? 1 : 0 });
    res.json({ success: true, region, stateId, status });
  } catch (error) {
    console.error('Error updating state:', error);
    res.status(500).json({ error: 'Failed to update state' });
  }
});

// Delete a state (set to "none")
app.delete('/api/states/:stateId', (req, res) => {
  try {
    const { stateId } = req.params;
    const region = req.query.region || 'us';

    const stmt = db.prepare('DELETE FROM state_visits WHERE region = ? AND state_id = ?');
    stmt.run(region, stateId);

    res.json({ success: true, region, stateId });
  } catch (error) {
    console.error('Error deleting state:', error);
    res.status(500).json({ error: 'Failed to delete state' });
  }
});

// Reset all data
app.post('/api/reset', (req, res) => {
  try {
    const stmt = db.prepare('DELETE FROM state_visits');
    stmt.run();

    res.json({ success: true });
  } catch (error) {
    console.error('Error resetting data:', error);
    res.status(500).json({ error: 'Failed to reset data' });
  }
});

// Get settings (colors)
app.get('/api/settings', (req, res) => {
  try {
    const stmt = db.prepare('SELECT key, value FROM settings');
    const rows = stmt.all();

    const settings = {};
    rows.forEach(row => {
      settings[row.key] = JSON.parse(row.value);
    });

    res.json(settings);
  } catch (error) {
    console.error('Error fetching settings:', error);
    res.status(500).json({ error: 'Failed to fetch settings' });
  }
});

// Save settings (colors)
app.post('/api/settings', (req, res) => {
  try {
    const { key, value } = req.body;

    if (!key || !value) {
      return res.status(400).json({ error: 'Key and value are required' });
    }

    const stmt = db.prepare(`
      INSERT INTO settings (key, value, updated_at)
      VALUES (?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(key) DO UPDATE SET
        value = excluded.value,
        updated_at = CURRENT_TIMESTAMP
    `);

    stmt.run(key, JSON.stringify(value));
    res.json({ success: true });
  } catch (error) {
    console.error('Error saving settings:', error);
    res.status(500).json({ error: 'Failed to save settings' });
  }
});

// Start server
app.listen(PORT, '0.0.0.0', () => {
  console.log(`🗺️  State Tracker server running at http://0.0.0.0:${PORT}`);
  console.log(`📊 Database: ${dbPath}`);
});

// Graceful shutdown
process.on('SIGINT', () => {
  db.close();
  console.log('\n👋 Database closed. Server shutting down.');
  process.exit(0);
});
