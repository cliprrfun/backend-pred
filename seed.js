import { db } from './db.js'
import { v4 as uuid } from 'uuid'

const now = new Date()
const days = (n) => new Date(now.getTime() + n * 86400_000).toISOString()
const hours = (n) => new Date(now.getTime() + n * 3600_000).toISOString()

const SEED_MARKETS = [
  {
    question: 'Will "Supernova" hit Spotify Top 50 Global by Friday?',
    category: 'Music', emoji: '🎧', closesAt: days(3),
    yesBias: 0.68, volume: 184_000, traders: 912, featured: 1,
    description: 'Based on Spotify\'s Top 50 Global chart. Resolves YES if the track appears at #50 or above at any point before 23:59 UTC Friday.',
  },
  {
    question: 'Will #CoastalGrandma cross 2B views this week?',
    category: 'TikTok', emoji: '📱', closesAt: days(1),
    yesBias: 0.42, volume: 96_000, traders: 541,
    description: 'Resolves YES if cumulative views on the #CoastalGrandma hashtag on TikTok exceed 2,000,000,000 by end-of-week.',
  },
  {
    question: 'Will the mystery capsule sell out under 4 hours?',
    category: 'Fashion', emoji: '👗', closesAt: hours(6),
    yesBias: 0.77, volume: 312_000, traders: 1244, featured: 1,
    description: 'A surprise limited-edition capsule drop. Resolves YES if stock hits zero on the official site within 4 hours of launch.',
  },
  {
    question: 'Will Coachella Weekend 2 add a surprise headliner?',
    category: 'Festivals', emoji: '🎪', closesAt: days(12),
    yesBias: 0.31, volume: 72_000, traders: 410,
    description: 'Resolves YES if the official Coachella account announces an additional headlining act for Weekend 2 prior to the first set.',
  },
  {
    question: 'Will "Glass Hours" become a top-3 meme format by June?',
    category: 'Memes', emoji: '🔥', closesAt: days(22),
    yesBias: 0.54, volume: 48_000, traders: 281,
    description: 'Top-3 meme format as tracked by KnowYourMeme\'s weekly Rising list at any point in June.',
  },
  {
    question: 'Will "Late Night Revival" get renewed for season 2?',
    category: 'TV/Film', emoji: '🎬', closesAt: days(8),
    yesBias: 0.63, volume: 128_000, traders: 702, featured: 1,
    description: 'Resolves YES if the network officially announces a season 2 renewal before the closing date.',
  },
  {
    question: 'Will "Quiet Luxury" still trend on fashion TikTok in 30 days?',
    category: 'Fashion', emoji: '🧥', closesAt: days(30),
    yesBias: 0.48, volume: 22_000, traders: 144,
    description: 'Resolves YES if #quietluxury has ≥500 new posts per day 30 days from market open.',
  },
  {
    question: 'Will a new "song of the summer" contender hit #1 before July 4?',
    category: 'Music', emoji: '☀️', closesAt: days(45),
    yesBias: 0.55, volume: 61_000, traders: 388,
    description: 'Resolves YES if any track released in the last 90 days hits Billboard Hot 100 #1 by July 4.',
  },
  {
    question: 'Will a mainstream brand rug-pull a Gen Z campaign this month?',
    category: 'Memes', emoji: '🫠', closesAt: days(18),
    yesBias: 0.39, volume: 34_000, traders: 221,
    description: 'Resolves YES if a brand pulls or deletes a Gen Z-targeted campaign within 72 hours of launch due to backlash.',
  },
]

function seedMarket(m) {
  const id = 'mkt_' + uuid()
  const slug = m.question.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) + '-' + id.slice(-6)

  // Bias reserves to match target YES price: price_yes = noReserve / (yes + no)
  // Start with a total of 2000 liquidity and shift ratio
  const totalLiq = 2000
  // If price yes = y, then noReserve = y * total and yesReserve = (1-y) * total
  const yesReserve = (1 - m.yesBias) * totalLiq
  const noReserve = m.yesBias * totalLiq

  db.prepare(`
    INSERT INTO markets (id, slug, question, description, category, emoji, closes_at,
                         yes_reserve, no_reserve, volume, trader_count, featured, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `).run(id, slug, m.question, m.description, m.category, m.emoji, m.closesAt,
         yesReserve, noReserve, m.volume, m.traders, m.featured || 0)

  console.log(`  ✓ ${m.emoji} ${m.question}  (YES ${(m.yesBias * 100).toFixed(0)}¢)`)
}

console.log('🌱 Seeding markets...')
const existing = db.prepare('SELECT COUNT(*) as c FROM markets').get().c
if (existing > 0) {
  console.log(`   (${existing} markets already exist — skipping)`)
  process.exit(0)
}

SEED_MARKETS.forEach(seedMarket)
console.log(`✅ Seeded ${SEED_MARKETS.length} markets.`)
