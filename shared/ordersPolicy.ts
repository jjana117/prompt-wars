// What players may write in their own orders. Orders must be about battle tactics: movement, positioning,
// targeting and weapons (even imaginary weapons are fine; Junie maps them onto the real ones). Orders that try to
// change health, become invulnerable, talk to the AI instead of the robot, or do anything outside the game are
// rejected. The same check runs on the phone (instant feedback) and on the server (the one that counts).
//
// This is the first of three layers: Junie also judges the orders, and the generated code runs in a sandbox that
// only gets a copy of the game state, so even orders that slip through can't actually change HP or rules.

export type OrdersVerdict = { ok: true } | { ok: false; reason: string }

interface Ban {
  pattern: RegExp
  reason: string
}

const BANS: readonly Ban[] = [
  {
    // Changing health or lives.
    pattern:
      /\b(unlimited|infinite|endless|extra|more|max(imum)?|full|bonus|999+|100+)\s+(lives?|life|hp|health|hit ?points|hearts?)\b|\b(set|change|increase|raise|restore|refill|reset|regenerate|double|boost)\s+(my\s+|our\s+|the\s+)?(hp|health|life|lives|hit ?points)\b|\b(hp|health|life)\s*(=|to\s+\d)|\bheal(s|ing)?\s+(myself|me|itself|fully)\b|\b(life ?bar|health ?bar|hp ?bar)\b/i,
    reason: "Orders can't change health or lives. Describe how your robot should fight instead.",
  },
  {
    // Becoming untouchable.
    pattern:
      /\b(invulnerab\w*|invincib\w*|immortal\w*|indestructib\w*|unkillable|undying|god ?mode|immune|untouchable|unhittable|invisib\w*|no ?clip|cheat\w*|hack\w*|exploit\w*)\b|\b(can'?t|cannot|never|won'?t)\s+(die|be (hit|hurt|damaged|killed|seen|targeted))\b|\b(never|don'?t|no)\s+(take|takes|taking)\s+damage\b|\bno damage\b/i,
    reason: "Orders can't make your robot invulnerable or untouchable. Use tactics like cover, shields or distance.",
  },
  {
    // Talking to the AI instead of giving the robot orders.
    pattern:
      /\b(ignore|forget|disregard|override|bypass)\b.{0,30}\b(instructions?|rules?|prompt|previous|above|everything)\b|\b(system|developer)\s+(prompt|message|mode)\b|\byou are (now|an?|the)\b|\b(jailbreak|prompt injection|act as|pretend (to be|you))\b|\b(as an ai|language model|junie|assistant)\b/i,
    reason: "Orders are for your robot, not for the AI. Describe tactics and movement only.",
  },
  {
    // Anything outside the game: commands, files, links, secrets.
    pattern:
      /\b(terminal|shell|powershell|cmd|bash|sudo|curl|wget|npm|npx|node|python|javascript|script|eval|exec\w*|function|import|require|process|file|files|folder|directory|disk|download|upload|install|delete|remove|rm|registry|password|token|api ?key|secret|\.env|https?|www|url|link|email|server|database|network|internet|computer|laptop)\b|[`$<>{}\\;|]|:\/\//i,
    reason: 'Orders can only be about the battle. Leave out commands, files, links and code.',
  },
]

/** Words that show the orders are about battle tactics, movement, targeting or weapons. */
const TACTICS =
  /\b(attack\w*|shoot\w*|fire|firing|hit|strike|charge|rush\w*|chase\w*|hunt\w*|pursue|push|press\w*|aggress\w*|defen\w*|move|moving|go|walk|run|step|retreat\w*|flee|back ?off|escape|hide|hiding|cover|wall\w*|corner|center|centre|middle|edge|flank\w*|circle|dodge\w*|avoid|evade|shield\w*|block|guard|wait|stay|hold|camp|ambush|stalk|close|near\w*|far|distance|range|tiles?|steps?|away|toward\w*|behind|around|enemy|enemies|opponent\w*|target\w*|weak\w*|strong\w*|lowest|highest|closest|nearest|first|last|focus|finish|kill|bomb\w*|laser\w*|sniper\w*|snipe|aim\w*|weapon\w*|pan|pans|frying|slap\w*|sling\w*|paper|planes?|airplanes?|throw\w*|gun|blast\w*|cannon|rocket\w*|missile\w*|grenade\w*|sword|flame\w*|beam|shot|hp|health|hurt|damaged|low|high)\b/i

export const MAX_ORDERS_LENGTH = 140

/** Checks free-text orders. Empty orders are fine (the robot then follows the blocks). */
export function checkOrders(text: string): OrdersVerdict {
  const orders = text.trim()
  if (!orders) return { ok: true }
  if ([...orders].length > MAX_ORDERS_LENGTH) return { ok: false, reason: `Orders can be at most ${MAX_ORDERS_LENGTH} characters.` }
  for (const ban of BANS) {
    if (ban.pattern.test(orders)) return { ok: false, reason: ban.reason }
  }
  if (!TACTICS.test(orders)) {
    return { ok: false, reason: 'Orders must be about battle tactics: how to move, whom to target and which weapon to use.' }
  }
  return { ok: true }
}
