// Constant Product Market Maker for binary outcome markets (YES/NO)
// Polymarket-style complete-sets model:
//   1 USDC mints 1 YES + 1 NO (one side will redeem for $1 at resolution)
//   Buy YES: mint complete set, deposit unwanted NO into xy=k pool, receive extra YES
// Per-share price stays in [0,1]; profits come from losers, not a house.
//
// v1 is buy-only. Users hold until market resolution. Sell-back requires
// swap-half-then-redeem logic — we'll add it once there's real liquidity depth.

export function currentPrice(yesReserve, noReserve) {
  const total = yesReserve + noReserve
  if (total === 0) return { yes: 0.5, no: 0.5 }
  return {
    yes: noReserve / total,
    no: yesReserve / total,
  }
}

export function quoteBuy(yesReserve, noReserve, side, amount) {
  if (amount <= 0) throw new Error('Amount must be positive')
  if (side !== 'YES' && side !== 'NO') throw new Error('Invalid side')

  const [myReserve, otherReserve] = side === 'YES'
    ? [yesReserve, noReserve]
    : [noReserve, yesReserve]

  // Pool invariant BEFORE the swap
  const k = myReserve * otherReserve
  // User deposits `amount` of the opposite side into the pool (from their minted complete set)
  const newOther = otherReserve + amount
  // Pool maintains k, so my-side reserve drops
  const newMy = k / newOther
  // Extra shares user gets out of the swap
  const extraFromSwap = myReserve - newMy
  // Total shares = amount they minted + the swap bonus
  const shares = amount + extraFromSwap
  const effectivePrice = amount / shares

  const newYesReserve = side === 'YES' ? newMy : newOther
  const newNoReserve = side === 'YES' ? newOther : newMy

  return {
    shares,
    effectivePrice,
    newYesReserve,
    newNoReserve,
    priceAfter: currentPrice(newYesReserve, newNoReserve),
  }
}

export function positionValue(yesShares, noShares, yesReserve, noReserve) {
  const { yes, no } = currentPrice(yesReserve, noReserve)
  return yesShares * yes + noShares * no
}

export function resolutionPayout(yesShares, noShares, invested, resolution) {
  if (resolution === 'YES') return yesShares
  if (resolution === 'NO') return noShares
  if (resolution === 'INVALID') return invested
  return 0
}
