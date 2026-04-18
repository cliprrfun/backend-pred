import jwt from 'jsonwebtoken'
import nacl from 'tweetnacl'
import bs58 from 'bs58'
import { db } from '../db.js'

const SECRET = process.env.JWT_SECRET || 'dev-secret-please-change'

export function signToken(payload) {
  return jwt.sign(payload, SECRET, { expiresIn: '30d' })
}

export function verifyToken(token) {
  try {
    return jwt.verify(token, SECRET)
  } catch {
    return null
  }
}

// Verify a Solana-style signature: nacl detached signature over UTF-8 message
export function verifySolanaSignature(walletAddress, message, signatureBase58) {
  try {
    const publicKey = bs58.decode(walletAddress)
    const signature = bs58.decode(signatureBase58)
    const messageBytes = new TextEncoder().encode(message)
    return nacl.sign.detached.verify(messageBytes, signature, publicKey)
  } catch (e) {
    return false
  }
}

// Express middleware: attaches req.user or 401s
export function requireAuth(req, res, next) {
  const auth = req.headers.authorization
  if (!auth?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No auth token' })
  }
  const token = auth.slice(7)
  const claims = verifyToken(token)
  if (!claims) return res.status(401).json({ error: 'Invalid or expired token' })

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(claims.sub)
  if (!user) return res.status(401).json({ error: 'User not found' })

  req.user = user
  next()
}

// Optional auth: attaches req.user if token present, otherwise continues
export function optionalAuth(req, res, next) {
  const auth = req.headers.authorization
  if (!auth?.startsWith('Bearer ')) return next()
  const claims = verifyToken(auth.slice(7))
  if (claims) {
    req.user = db.prepare('SELECT * FROM users WHERE id = ?').get(claims.sub)
  }
  next()
}
