import express from 'express'
import { db } from '../db.js'
import { currentPrice, positionValue } from '../lib/amm.js'

const router = express.Router()

// GET /api/leaderboard — top by (realized + unrealized) pnl
router.get('/', (req, res) => {
  const { window = 'all', limit = 25 } = req.query

  // Aggregate per-user stats
  const users = db.prepare(`
    SELECT u.id, u.display_name, u.wallet, u.is_demo, u.balance,
           COALESCE(SUM(p.realized_pnl), 0) AS realized,
           COUNT(DISTINCT p.market_id) AS markets_traded
    FROM users u
    LEFT JOIN positions p ON p.user_id = u.id
    GROUP BY u.id
  `).all()

  const rows = users.map(u => {
    const openPositions = db.prepare(`
      SELECT p.*, m.yes_reserve, m.no_reserve, m.resolution
      FROM positions p
      JOIN markets m ON m.id = p.market_id
      WHERE p.user_id = ? AND m.resolution IS NULL AND (p.yes_shares > 0 OR p.no_shares > 0)
    `).all(u.id)

    let unrealized = 0
    let invested = 0
    for (const p of openPositions) {
      const v = positionValue(p.yes_shares, p.no_shares, p.yes_reserve, p.no_reserve)
      unrealized += v - p.invested
      invested += p.invested
    }

    const totalPnl = u.realized + unrealized
    return {
      userId: u.id,
      displayName: u.display_name || (u.wallet ? u.wallet.slice(0, 4) + '...' + u.wallet.slice(-4) : 'anon'),
      isDemo: !!u.is_demo,
      realizedPnl: u.realized,
      unrealizedPnl: unrealized,
      totalPnl,
      marketsTraded: u.markets_traded,
      activeInvested: invested,
    }
  })
    .filter(r => r.marketsTraded > 0)
    .sort((a, b) => b.totalPnl - a.totalPnl)
    .slice(0, Number(limit))

  res.json({ leaderboard: rows })
})

export default router
