import { BallLike, InningsScorecard } from './scorecard';

const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.0-flash';

async function callGemini(systemInstruction: string, userPrompt: string, maxTokens = 160): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);

    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: maxTokens,
        },
      }),
    });
    clearTimeout(timeout);

    if (!resp.ok) return null;
    const data: any = await resp.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    return typeof text === 'string' ? text.trim() : null;
  } catch {
    return null;
  }
}

function deterministicCommentary(ball: BallLike): string {
  const label = `${ball.over}.${ball.ballInOver}`;
  if (ball.isWicket) {
    return `${label} OUT! ${ball.batter} is ${ball.wicketType || 'dismissed'} off ${ball.bowler}!`;
  }
  if (ball.extraType === 'wide') {
    return `${label} Wide from ${ball.bowler}, ${ball.totalRuns} extra run(s) added.`;
  }
  if (ball.extraType === 'noball') {
    return `${label} No-ball by ${ball.bowler}! ${ball.totalRuns} runs off the delivery.`;
  }
  if (ball.runsOffBat === 6) {
    return `${label} SIX! ${ball.batter} launches ${ball.bowler} over the ropes!`;
  }
  if (ball.runsOffBat === 4) {
    return `${label} FOUR! Crisp boundary by ${ball.batter} off ${ball.bowler}.`;
  }
  if (ball.runsOffBat === 0) {
    return `${label} Dot ball from ${ball.bowler}, ${ball.batter} defends solidly.`;
  }
  return `${label} ${ball.batter} works ${ball.bowler} for ${ball.runsOffBat} run${ball.runsOffBat > 1 ? 's' : ''}.`;
}

export async function generateBallCommentary(ball: BallLike, useLlm: boolean): Promise<string> {
  if (!useLlm) return deterministicCommentary(ball);

  const system =
    'You are a concise cricket commentator. Write exactly ONE lively sentence describing ONLY the given ball JSON. Do not invent fielders, venues, speeds, or match totals not in the JSON.';
  const prompt = `Ball data: ${JSON.stringify({
    over: `${ball.over}.${ball.ballInOver}`,
    batter: ball.batter,
    bowler: ball.bowler,
    runsOffBat: ball.runsOffBat,
    extras: ball.extras,
    extraType: ball.extraType,
    totalRuns: ball.totalRuns,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType || null,
  })}`;

  const llm = await callGemini(system, prompt, 70);
  return llm || deterministicCommentary(ball);
}

const ABUSIVE_PATTERNS = [
  /\b(fuck|fucking|fucker|shit|bitch|asshole|bastard|dick|cunt|slut|whore|motherfucker)\b/i,
  /\b(idiot|moron|stupid\s+loser|kill\s+yourself|kys|die\s+now|hate\s+you|trash\s+scum)\b/i,
  /\b(chutiya|madarchod|behenchod|bhosdike|harami|kamina|gaandu)\b/i,
  /\b(nigger|faggot|retard|spic|kike|chink)\b/i,
];

export async function moderateChatMessage(text: string): Promise<{ allowed: boolean; reason?: string }> {
  const trimmed = text.trim();
  if (!trimmed) return { allowed: false, reason: 'Message cannot be empty' };

  // Fast deterministic pre-filter ensures instant 422 even without LLM quota
  for (const pattern of ABUSIVE_PATTERNS) {
    if (pattern.test(trimmed)) {
      return { allowed: false, reason: 'Message blocked for abusive or offensive language' };
    }
  }

  const system =
    'You are a strict chat moderator for a sports fan chat. Reply with ONLY "ALLOW" or "BLOCK". Reply BLOCK for profanity, slurs, harassment, threats, hate speech, or personal abuse. Reply ALLOW for normal sports banter and excitement.';
  const llm = await callGemini(system, `Message: "${trimmed}"`, 10);
  if (llm && llm.toUpperCase().startsWith('BLOCK')) {
    return { allowed: false, reason: 'Message blocked by AI moderation' };
  }
  return { allowed: true };
}

export interface MatchSnapshotForAI {
  matchId: string;
  title: string;
  teamA: string;
  teamB: string;
  currentInnings: 1 | 2;
  innings1: InningsScorecard;
  innings2: InningsScorecard;
  totalBallsRecorded: number;
}

function deterministicAnswer(question: string, snapshot: MatchSnapshotForAI): string {
  const q = question.toLowerCase();
  const active = snapshot.currentInnings === 1 ? snapshot.innings1 : snapshot.innings2;
  const allBatters = [...snapshot.innings1.batters, ...snapshot.innings2.batters].sort((a, b) => b.runs - a.runs);
  const allBowlers = [...snapshot.innings1.bowlers, ...snapshot.innings2.bowlers].sort((a, b) => b.wickets - a.wickets || a.economy - b.economy);

  if (snapshot.totalBallsRecorded === 0) {
    return 'No balls have been recorded in the current match cycle yet, so I cannot answer that from the match data.';
  }
  if (q.includes('top scorer') || q.includes('most runs') || q.includes('highest scorer')) {
    const top = allBatters[0];
    if (!top) return 'No batting stats are available yet.';
    return `The top scorer so far is ${top.name} with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes, SR ${top.strikeRate}).`;
  }
  if (q.includes('top bowler') || q.includes('most wickets') || q.includes('best bowler')) {
    const top = allBowlers[0];
    if (!top) return 'No bowling stats are available yet.';
    return `The leading wicket-taker is ${top.name} with ${top.wickets} wicket(s) for ${top.runsConceded} runs in ${top.overs} overs (Econ ${top.economy}).`;
  }
  if (q.includes('score') || q.includes('run rate') || q.includes('overs') || q.includes('wickets')) {
    return `Innings ${active.innings}: ${active.runs}/${active.wickets} in ${active.overs} overs (Run rate: ${active.runRate}, Extras: ${active.extras}).`;
  }
  if (q.includes('extra')) {
    return `There have been ${active.extras} extras in innings ${active.innings}.`;
  }
  return 'The stored match data does not contain enough information to answer that question.';
}

export async function answerMatchQuestion(question: string, snapshot: MatchSnapshotForAI): Promise<string> {
  const system = [
    'You are Krikbuzz AI, a strictly grounded cricket match analyst.',
    'Answer the user question using ONLY the exact numbers and facts present in the provided MATCH_DATA JSON.',
    'NEVER invent, estimate, or extrapolate any statistic, venue, weather, pitch report, or historical fact not in MATCH_DATA.',
    'If the question asks about something not present in MATCH_DATA (such as weather, stadium, umpire, player age, or future outcome), refuse clearly by saying the stored match data does not contain that information.',
    'Keep answers concise (1-3 sentences).',
  ].join(' ');

  const prompt = `MATCH_DATA:
${JSON.stringify(snapshot)}

QUESTION: ${question}`;
  const llm = await callGemini(system, prompt, 180);
  return llm || deterministicAnswer(question, snapshot);
}

export async function generateInningsSummary(teamName: string, scorecard: InningsScorecard): Promise<string[]> {
  const fallback = [
    `${teamName} finished on ${scorecard.runs}/${scorecard.wickets} in ${scorecard.overs} overs (RR ${scorecard.runRate}).`,
    scorecard.batters[0]
      ? `Top batter: ${scorecard.batters[0].name} scored ${scorecard.batters[0].runs} (${scorecard.batters[0].balls} balls).`
      : 'No standout batting milestone recorded.',
    scorecard.bowlers[0]
      ? `Pick of the bowlers: ${scorecard.bowlers[0].name} took ${scorecard.bowlers[0].wickets}/${scorecard.bowlers[0].runsConceded} in ${scorecard.bowlers[0].overs} overs.`
      : 'Disciplined bowling effort overall.',
  ];

  const system =
    'Write exactly 3 short bullet highlights (one per line, no markdown bullets) summarizing this cricket innings using ONLY the provided JSON stats.';
  const llm = await callGemini(system, JSON.stringify({ teamName, ...scorecard }), 160);
  if (!llm) return fallback;
  const lines = llm
    .split('\\n')
    .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter(Boolean)
    .slice(0, 3);
  return lines.length === 3 ? lines : fallback;
}
