require('dotenv').config();
const pool = require('./config/db');

const express = require('express');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

// Protected stats fetch endpoint
app.get('/api/fetch-stats', async (req, res) => {
  const key = req.query.key;
  if (!key || key !== process.env.STATS_CRON_SECRET) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const runFetchJob = require('./jobs/fetchStats');
    await runFetchJob();
    res.json({ success: true, message: 'Stats synchronized successfully' });
  } catch (err) {
    console.error('Error running stats sync job via endpoint:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Routes
app.use('/api/projects', require('./routes/projects'));
app.use('/api/skills', require('./routes/skills'));
app.use('/api/certifications', require('./routes/certifications'));
app.use('/api/experience', require('./routes/experience'));
app.use('/api/stats', require('./routes/stats'));

// Daily cron schedule at midnight
const cron = require('node-cron');
const runFetchJob = require('./jobs/fetchStats');
cron.schedule('0 0 * * *', () => {
  console.log('Running daily cron sync for stats...');
  runFetchJob().catch(err => console.error('Cron job error:', err));
});

// Startup stats sync check
async function startupStatsSync() {
  try {
    const result = await pool.query('SELECT last_updated FROM stats ORDER BY last_updated DESC LIMIT 1');
    const lastUpdated = result.rows[0]?.last_updated;
    const now = new Date();
    if (!lastUpdated) {
      console.log('No stats timestamp found, running initial sync...');
      const runFetchJob = require('./jobs/fetchStats');
      runFetchJob().catch(err => console.error('Startup stats sync error:', err));
    } else {
      const diffHours = (now - new Date(lastUpdated)) / (1000 * 60 * 60);
      if (diffHours > 20) {
        console.log(`Stats outdated (${diffHours.toFixed(2)}h ago), running sync...`);
        const runFetchJob = require('./jobs/fetchStats');
        runFetchJob().catch(err => console.error('Startup stats sync error:', err));
      } else {
        console.log(`Stats recent (${diffHours.toFixed(2)}h ago), skipping startup sync.`);
      }
    }
  } catch (err) {
    console.error('Error checking stats during startup:', err);
    const runFetchJob = require('./jobs/fetchStats');
    runFetchJob().catch(e => console.error('Startup stats sync after error failed:', e));
  }
}

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
  // Trigger async startup stats sync (non-blocking)
  startupStatsSync();
});
