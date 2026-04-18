import express from 'express'
import { v4 as uuid } from 'uuid'
import { db } from '../db.js'
import { signToken, verifySolanaSignature, requireAuth } from '../lib/auth.js'

const router = express.Router()
const FAUCET_AMOUNT = Number(process.env.DEMO_FAUCET_AMOUNT || 10000)

// POST /api/auth/demo — create a new demo user or return existing one by demoId cookie
router.post('/demo', (req, res) => {
  const { existingUserId } = req.body || {}

  if (existingUserId) {
    const existing = db.prepare('SELECT * FROM users WHERE id = ? AND is_demo = 1').get(existingUserId)
    if (existing) {
      const token = signToken({ sub: existing.id, demo: true })
      return res.json({ token, user: publicUser(existing) })
    }
  }

  const id = 'demo_' + uuid()
  const displayName = generateDemoName()
  db.prepare(`
    INSERT INTO users (id, is_demo, display_name, balance, last_faucet_at)
    VALUES (?, 1, ?, ?, datetime('now'))
  `).run(id, displayName, FAUCET_AMOUNT)

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id)
  const token = signToken({ sub: id, demo: true })
  res.json({ token, user: publicUser(user) })
})

// POST /api/auth/nonce — body: { wallet }
router.post('/nonce', (req, res) => {
  const { wallet } = req.body || {}
  if (!wallet) return res.status(400).json({ error: 'Missing wallet' })

  const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36)
  const message = `Sign in to Cliprr\n\nNonce: ${nonce}\nIssued: ${new Date().toISOString()}`
  const expires = new Date(Date.now() + 5 * 60_000).toISOString()

  db.prepare(`
    INSERT INTO nonces (wallet, nonce, expires_at)
    VALUES (?, ?, ?)
    ON CONFLICT(wallet) DO UPDATE SET nonce=excluded.nonce, expires_at=excluded.expires_at
  `).run(wallet, nonce, expires)

  res.json({ nonce, message })
})

// POST /api/auth/verify — body: { wallet, signature, message }
router.post('/verify', (req, res) => {
  const { wallet, signature, message } = req.body || {}
  if (!wallet || !signature || !message) {
    return res.status(400).json({ error: 'Missing wallet, signature, or message' })
  }

  const row = db.prepare('SELECT * FROM nonces WHERE wallet = ?').get(wallet)
  if (!row) return res.status(400).json({ error: 'No nonce issued. Request one first.' })
  if (new Date(row.expires_at) < new Date()) {
    return res.status(400).json({ error: 'Nonce expired' })
  }
  if (!message.includes(row.nonce)) {
    return res.status(400).json({ error: 'Nonce mismatch' })
  }

  const ok = verifySolanaSignature(wallet, message, signature)
  if (!ok) return res.status(401).json({ error: 'Invalid signature' })

  db.prepare('DELETE FROM nonces WHERE wallet = ?').run(wallet)

  let user = db.prepare('SELECT * FROM users WHERE wallet = ?').get(wallet)
  if (!user) {
    const id = 'user_' + uuid()
    db.prepare(`
      INSERT INTO users (id, wallet, is_demo, display_name, balance)
      VALUES (?, ?, 0, ?, 0)
    `).run(id, wallet, shortWallet(wallet))
    user = db.prepare('SELECT * FROM users WHERE id = ?').get(id)
  }

  const token = signToken({ sub: user.id, demo: false })
  res.json({ token, user: publicUser(user) })
})

// GET /api/auth/me
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) })
})

// ---- helpers ----
function publicUser(u) {
  return {
    id: u.id,
    wallet: u.wallet,
    isDemo: !!u.is_demo,
    displayName: u.display_name,
    balance: u.balance,
    createdAt: u.created_at,
  }
}

function shortWallet(w) {
  return w.slice(0, 4) + '...' + w.slice(-4)
}

function generateDemoName() {
  const adj = ['neon', 'quiet', 'glass', 'early', 'loud', 'soft', 'raw', 'new', 'kinetic', 'tidal']
  const noun = ['signal', 'tremor', 'echo', 'wave', 'clip', 'pulse', 'drift', 'beat', 'fade', 'cue']
  const n = Math.floor(Math.random() * 9999)
  return `${adj[Math.floor(Math.random() * adj.length)]}-${noun[Math.floor(Math.random() * noun.length)]}-${n}`
}

export default router
