import express from 'express';
import fs from 'fs';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import mongoose from 'mongoose';
import { initBot } from './telegram/bot';
import { webhookCallback } from 'grammy';
import axios from 'axios';
import apiRouter from './routes/api';

const envPath = fs.existsSync(path.join(process.cwd(), '.env')) 
  ? path.join(process.cwd(), '.env')
  : path.join(process.cwd(), '../.env');
dotenv.config({ path: envPath });

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/attendance';
const RENDER_URL = process.env.RENDER_EXTERNAL_URL; // Render provides this automatically

mongoose.connect(MONGODB_URI)
  .then(() => console.log('🍃 Connected to MongoDB'))
  .catch(err => console.error('❌ MongoDB connection error:', err));

const app = express();
const PORT = parseInt(process.env.PORT ?? '3000', 10);

app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.use((req, res, next) => {
  if (req.url !== '/health' && req.url !== '/api/bot-webhook') {
    console.log(`[${new Date().toLocaleTimeString()}] ${req.method} ${req.url}`);
  }
  next();
});

// Init Bot
const bot = initBot();

// Webhook route
app.post('/api/bot-webhook', webhookCallback(bot, 'express'));

app.use('/api', apiRouter);

app.get('/health', (_req, res) => res.json({ status: 'ok' }));

app.listen(PORT, '0.0.0.0', async () => {
  console.log(`🚀 Backend running at http://0.0.0.0:${PORT}`);
  
  // Set webhook on startup if on Render
  if (RENDER_URL) {
    try {
      const webhookUrl = `${RENDER_URL}/api/bot-webhook`;
      await bot.api.setWebhook(webhookUrl);
      console.log(`🤖 Telegram webhook set to: ${webhookUrl}`);
    } catch (e: any) {
      console.error('❌ Failed to set Telegram webhook:', e.message);
    }
  } else {
    // Fallback to polling for local development if no RENDER_URL
    console.log('🏠 Local development: starting bot via long polling...');
    bot.start({ drop_pending_updates: true }).catch(err => console.error('Bot polling error:', err));
  }
});

// Anti-sleep pinger (runs every 10 minutes)
if (RENDER_URL) {
  setInterval(async () => {
    try {
      await axios.get(`${RENDER_URL}/health`);
      // console.log('⏰ Anti-sleep ping sent');
    } catch (e) {
      // console.error('❌ Anti-sleep ping failed');
    }
  }, 10 * 60 * 1000);
}

process.on('uncaughtException', (err) => {
  console.error('⚠️ [uncaughtException]:', err.message);
});

process.on('unhandledRejection', (reason) => {
  console.error('⚠️ [unhandledRejection]:', reason);
});
