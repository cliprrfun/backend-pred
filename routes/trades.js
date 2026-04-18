import express from 'express'
import { v4 as uuid } from 'uuid'
import { db, txn } from '../db.js'
import { quoteBuy } from '../lib/amm.js'
import { requireAuth } from '../lib/auth.js'

const router = express.Router()

// POST /api/trades/quote — body: { marketId, side, amount }
// Returns shares, effective price, price after — without executing.
router.post('/quote', (req, res) => {
  const { marketId, side, amount } = req.body || {}
  if (!marketId || !side || !amount) return res.status(400).json({ error: 'Missing params' })

  const m = db.prepare('SELECT * FROM markets WHERE id = ?').get(marketId)
  if (!m) return res.status(404).json({ error: 'Market not found' })
  if (m.resolution) return res.status(400).json({ error: 'Market already resolved' })

  try {
    const q = quoteBuy(m.yes_reserve, m.no_reserve, side, Number(amount))
    res.json({
      shares: q.shares,
      effectivePrice: q.effectivePrice,
      priceAfter: q.priceAfter,
    })
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

// POST /api/trades — body: { marketId, side, amount } — executes
router.post('/', requireAuth, (req, res) => {
  const { marketId, side, amount } = req.body || {}
  const amt = Number(amount)
  if (!marketId || !side || !amt || amt <= 0) {
    return res.status(400).json({ error: 'Missing or invalid params' })
  }
  if (amt > req.user.balance) {
    return res.status(400).json({ error: 'Insufficient balance', balance: req.user.balance })
  }

  try {
    const result = txn(() => {
      const m = db.prepare('SELECT * FROM markets WHERE id = ?').get(marketId)
      if (!m) throw new Error('Market not found')
      if (m.resolution) throw new Error('Market already resolved')
      if (new Date(m.closes_at) < new Date()) throw new Error('Market closed for trading')

      const q = quoteBuy(m.yes_reserve, m.no_reserve, side, amt)

      // Debit user balance
      db.prepare('UPDATE users SET balance = balance - ? WHERE id = ?').run(amt, req.user.id)

      // Update market reserves + stats
      db.prepare(`
        UPDATE markets
        SET yes_reserve = ?, no_reserve = ?, volume = volume + ?
        WHERE id = ?
      `).run(q.newYesReserve, q.newNoReserve, amt, m.id)

      // Upsert position
      const existing = db.prepare('SELECT * FROM positions WHERE user_id = ? AND market_id = ?')
        .get(req.user.id, m.id)

      if (existing) {
        const yesDelta = side === 'YES' ? q.shares : 0
        const noDelta = side === 'NO' ? q.shares : 0
        db.prepare(`
          UPDATE positions
          SET yes_shares = yes_shares + ?, no_shares = no_shares + ?, invested = invested + ?, updated_at = datetime('now')
          WHERE user_id = ? AND market_id = ?
        `).run(yesDelta, noDelta, amt, req.user.id, m.id)
      } else {
        db.prepare(`
          INSERT INTO positions (user_id, market_id, yes_shares, no_shares, invested)
          VALUES (?, ?, ?, ?, ?)
        `).run(
          req.user.id,
          m.id,
          side === 'YES' ? q.shares : 0,
          side === 'NO' ? q.shares : 0,
          amt
        )
        // First-time trader in this market
        db.prepare('UPDATE markets SET trader_count = trader_count + 1 WHERE id = ?').run(m.id)
      }

      // Record trade
      const tradeId = 'trd_' + uuid()
      db.prepare(`
        INSERT INTO trades (id, market_id, user_id, side, action, amount, shares, price)
        VALUES (?, ?, ?, ?, 'BUY', ?, ?, ?)
      `).run(tradeId, m.id, req.user.id, side, amt, q.shares, q.effectivePrice)

      return {
        tradeId,
        shares: q.shares,
        effectivePrice: q.effectivePrice,
        priceAfter: q.priceAfter,
        newBalance: req.user.balance - amt,
      }
    })()

    res.json(result)
  } catch (e) {
    res.status(400).json({ error: e.message })
  }
})

export default router
