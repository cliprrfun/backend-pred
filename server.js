import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import morgan from 'morgan'
import rateLimit from 'express-rate-limit'

import authRoutes from './routes/auth.js'
import marketRoutes from './routes/markets.js'
import tradeRoutes from './routes/trades.js'
import meRoutes from './routes/me.js'
import leaderboardRoutes from './routes/leaderboard.js'

const app = express()
const PORT = process.env.PORT || 8787
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*'

app.use(cors({
  origin: CORS_ORIGIN === '*' ? true : CORS_ORIGIN.split(','),
  credentials: true,
}))
app.use(express.json({ limit: '1mb' }))
app.use(morgan('tiny'))

// Rate limit the write-heavy routes
const writeLimit = rateLimit({
  windowMs: 60_000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
})
app.use('/api/trades', writeLimit)
app.use('/api/auth', writeLimit)

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'cliprr-api', time: new Date().toISOString() })
})

app.use('/api/auth', authRoutes)
app.use('/api/markets', marketRoutes)
app.use('/api/trades', tradeRoutes)
app.use('/api/me', meRoutes)
app.use('/api/leaderboard', leaderboardRoutes)

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: 'Not found', path: req.path })
})

// Error handler
app.use((err, req, res, next) => {
  console.error(err)
  res.status(500).json({ error: err.message || 'Internal error' })
})

app.listen(PORT, () => {
  console.log(`🪩  Cliprr API listening on http://localhost:${PORT}`)
  console.log(`   CORS origin: ${CORS_ORIGIN}`)
})
