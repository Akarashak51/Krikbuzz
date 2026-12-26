import React, { useEffect, useRef, useState } from 'react';
import {
  Activity, Bell, BellOff, Flame, LogOut, MessageSquare, Mic, MicOff,
  Radio, Send, Shield, Sparkles, Sun, Moon, Trophy, User as UserIcon, WifiOff, Zap,
} from 'lucide-react';
import { apiFetch } from './lib/api';
import { useMatchSocket } from './hooks/useMatchSocket';
import {
  BallEvent, ChatMsg, InningsScorecard, LeaderboardEntry, MatchInfo, PredictionItem, User,
} from './types';

type Tab = 'feed' | 'predict' | 'leaderboard' | 'chat' | 'ask';
const CACHE_KEY = 'krikbuzz_offline_snapshot_v1';

export default function App() {
  const [match, setMatch] = useState<MatchInfo | null>(null);
  const [scorecard, setScorecard] = useState<InningsScorecard | null>(null);
  const [teamScorecards, setTeamScorecards] = useState<Array<{ innings: 1 | 2; team: string; scorecard: InningsScorecard }>>([]);
  const [scorecardInnings, setScorecardInnings] = useState<1 | 2>(1);
  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [myPredictions, setMyPredictions] = useState<PredictionItem[]>([]);
  const [highlights, setHighlights] = useState<string[]>([]);

  const [tab, setTab] = useState<Tab>('feed');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    localStorage.getItem('kb_theme') === 'light' ? 'light' : 'dark'
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('kb_theme', theme);
  }, [theme]);

  // Auth state
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('kb_token'));
  const [user, setUser] = useState<User | null>(() => {
    try {
      const raw = localStorage.getItem('kb_user');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [authForm, setAuthForm] = useState({ name: '', email: '', password: '' });
  const [authError, setAuthError] = useState<string | null>(null);

  // Predictions state
  const [predOver, setPredOver] = useState(1);
  const [predStatus, setPredStatus] = useState<string | null>(null);

  // Chat state
  const [chatInput, setChatInput] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatSending, setChatSending] = useState(false);
  const [cheerBanner, setCheerBanner] = useState<string | null>(null);
  const [floatingCheers, setFloatingCheers] = useState<Array<{ id: string; emoji: string; label: string; left: number }>>([]);

  function floatCheer(emoji: string, label: string) {
    const id = `${Date.now()}-${Math.random()}`;
    setFloatingCheers((current) => [...current.slice(-11), { id, emoji, label, left: 8 + Math.random() * 78 }]);
    window.setTimeout(() => setFloatingCheers((current) => current.filter((cheer) => cheer.id !== id)), 3200);
  }

  // Ask AI state (+ Voice bonus)
  const [askInput, setAskInput] = useState('');
  const [askHistory, setAskHistory] = useState<Array<{ q: string; a: string }>>([]);
  const [askLoading, setAskLoading] = useState(false);
  const [listening, setListening] = useState(false);

  // Bonus: Wicket browser notifications
  const [wicketAlerts, setWicketAlerts] = useState(false);

  const lastSeqRef = useRef<number>(0);

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Load initial match state (with offline cache fallback for PWA)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        setLoading(true);
        const [{ matches }, ballsRes, lbRes, chatRes, firstCard, secondCard] = await Promise.all([
          apiFetch<{ matches: MatchInfo[] }>('/api/matches'),
          apiFetch<{ balls: BallEvent[] }>('/api/matches/demo/balls?since=0'),
          apiFetch<{ leaderboard: LeaderboardEntry[] }>('/api/matches/demo/leaderboard'),
          apiFetch<{ messages: ChatMsg[] }>('/api/matches/demo/chat'),
          apiFetch<{ innings: 1 | 2; team: string; scorecard: InningsScorecard }>('/api/matches/demo/scorecard?innings=1'),
          apiFetch<{ innings: 1 | 2; team: string; scorecard: InningsScorecard }>('/api/matches/demo/scorecard?innings=2'),
        ]);
        if (!active) return;

        const demo = matches.find((m) => m.matchId === 'demo') || matches[0] || null;
        if (demo) {
          setMatch(demo);
          setScorecard(demo.scorecard);
          setHighlights(demo.inningsSummary || []);
          setPredOver(Math.min(demo.scorecard.currentOver + 1, demo.oversPerInnings - 1));
        }

        const recent = ballsRes.balls.slice(-40);
        if (recent.length > 0) {
          lastSeqRef.current = recent[recent.length - 1].seq;
        }
        setBalls(recent.reverse());
        setLeaderboard(lbRes.leaderboard);
        setChat(chatRes.messages);
        setTeamScorecards([firstCard, secondCard]);
        setScorecardInnings(demo?.currentInnings || 1);
        setError(null);

        if (demo) {
          localStorage.setItem(CACHE_KEY, JSON.stringify({ match: demo, scorecard: demo.scorecard, balls: recent.slice(-20) }));
        }
      } catch (err: any) {
        const cached = localStorage.getItem(CACHE_KEY);
        if (cached) {
          const parsed = JSON.parse(cached);
          setMatch(parsed.match);
          setScorecard(parsed.scorecard);
          setBalls(parsed.balls || []);
          setError('Showing cached offline scorecard.');
        } else {
          setError(err.message || 'Unable to connect to Krikbuzz Live server.');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!token) {
      setMyPredictions([]);
      return;
    }
    apiFetch<{ predictions: PredictionItem[] }>('/api/matches/demo/predictions/me', {}, token)
      .then((res) => setMyPredictions(res.predictions))
      .catch(() => {});
  }, [token]);

  const wsStatus = useMatchSocket('demo', lastSeqRef, {
    onBall: (ball, nextScorecard) => {
      if (ball.isWicket || ball.runsOffBat === 6) {
        setCheerBanner(ball.isWicket
          ? `WICKET! ${match?.teamB || 'Australia'} fans, make some noise!`
          : `SIX! ${match?.teamA || 'India'} fans, let’s hear you!`);
        window.setTimeout(() => setCheerBanner(null), 4200);
      }
      setBalls((prev) => {
        if (prev.some((b) => b.seq === ball.seq)) return prev;
        return [ball, ...prev].slice(0, 50);
      });
      if (nextScorecard) {
        setScorecard(nextScorecard);
        setTeamScorecards((cards) => cards.map((card) => card.innings === nextScorecard.innings ? { ...card, scorecard: nextScorecard } : card));
        setMatch((prev) => {
          if (!prev) return prev;
          const updated = { ...prev, currentInnings: nextScorecard.innings, scorecard: nextScorecard };
          localStorage.setItem(CACHE_KEY, JSON.stringify({ match: updated, scorecard: nextScorecard }));
          return updated;
        });
        setPredOver((curr) => (curr <= nextScorecard.currentOver ? nextScorecard.currentOver + 1 : curr));
      }
      if (ball.isWicket && wicketAlerts && 'Notification' in window && Notification.permission === 'granted') {
        new Notification('WICKET! · Krikbuzz Live', {
          body: `${ball.batter} is ${ball.wicketType || 'out'} off ${ball.bowler}!`,
        });
      }
    },
    onCommentary: (seq, commentary) => {
      setBalls((prev) => prev.map((b) => (b.seq === seq ? { ...b, commentary } : b)));
    },
    onChat: (msg) => {
      setChat((prev) => [...prev.slice(-49), msg]);
      const reaction = msg.text.match(/^(🔥|🙌|💯|❤️|👏|😮)\s*(.*)$/u);
      if (reaction) floatCheer(reaction[1], `${msg.userName}: ${reaction[2]}`);
    },
    onLeaderboard: (rows) => {
      setLeaderboard(rows);
      if (token) {
        apiFetch<{ predictions: PredictionItem[] }>('/api/matches/demo/predictions/me', {}, token)
          .then((res) => setMyPredictions(res.predictions))
          .catch(() => {});
      }
    },
    onInningsSummary: (lines) => {
      setHighlights(lines);
    },
  });

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    try {
      const endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/signup';
      const body =
        authMode === 'login'
          ? { email: authForm.email, password: authForm.password }
          : { name: authForm.name, email: authForm.email, password: authForm.password };
      const res = await apiFetch<{ token: string; user: User }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setToken(res.token);
      setUser(res.user);
      localStorage.setItem('kb_token', res.token);
      localStorage.setItem('kb_user', JSON.stringify(res.user));
      setAuthModalOpen(false);
      setAuthForm({ name: '', email: '', password: '' });
    } catch (err: any) {
      setAuthError(err.message);
    }
  }

  function logout() {
    setToken(null);
    setUser(null);
    localStorage.removeItem('kb_token');
    localStorage.removeItem('kb_user');
  }

  async function submitPrediction(bucket: '0-5' | '6-10' | '11+') {
    if (!token) {
      setAuthModalOpen(true);
      return;
    }
    setPredStatus(null);
    try {
      const res = await apiFetch<{ prediction: PredictionItem }>(
        '/api/matches/demo/predictions',
        {
          method: 'POST',
          body: JSON.stringify({
            innings: match?.currentInnings || 1,
            over: predOver,
            bucket,
          }),
        },
        token
      );
      setMyPredictions((prev) => [res.prediction, ...prev]);
      setPredStatus(`Locked in "${bucket}" for Over ${predOver + 1}!`);
    } catch (err: any) {
      setPredStatus(err.message);
    }
  }

  async function sendChat(e: React.FormEvent) {
    e.preventDefault();
    if (!token) {
      setAuthModalOpen(true);
      return;
    }
    const text = chatInput.trim();
    if (!text) return;
    setChatError(null);
    setChatSending(true);
    try {
      await apiFetch('/api/matches/demo/chat', { method: 'POST', body: JSON.stringify({ text }) }, token);
      setChatInput('');
    } catch (err: any) {
      setChatError(err.message);
    } finally {
      setChatSending(false);
    }
  }

  async function sendQuickCheer(emoji: string, label: string) {
    if (!token) {
      setAuthModalOpen(true);
      return;
    }
    setChatError(null);
    floatCheer(emoji, `${user?.name || 'You'}: ${label}`);
    try {
      await apiFetch('/api/matches/demo/chat', {
        method: 'POST',
        body: JSON.stringify({ text: `${emoji} ${label}` }),
      }, token);
    } catch (err: any) {
      setChatError(err.message);
    }
  }

  async function askQuestion(questionText?: string) {
    const q = (questionText ?? askInput).trim();
    if (!q) return;
    setAskLoading(true);
    try {
      const res = await apiFetch<{ answer: string }>('/api/matches/demo/ask', {
        method: 'POST',
        body: JSON.stringify({ question: q }),
      });
      setAskHistory((prev) => [{ q, a: res.answer }, ...prev]);
      setAskInput('');
    } catch (err: any) {
      setAskHistory((prev) => [{ q, a: `Error: ${err.message}` }, ...prev]);
    } finally {
      setAskLoading(false);
    }
  }

  function startVoiceAsk() {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      alert('Voice recognition is not supported in this browser.');
      return;
    }
    const recognition = new SpeechRec();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    setListening(true);
    recognition.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript;
      setListening(false);
      if (transcript) {
        setAskInput(transcript);
        askQuestion(transcript);
      }
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognition.start();
  }

  async function toggleWicketAlerts() {
    if (!('Notification' in window)) {
      alert('Browser notifications are not supported here.');
      return;
    }
    if (wicketAlerts) {
      setWicketAlerts(false);
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') setWicketAlerts(true);
  }

  async function triggerAdminSimulate() {
    if (!token) return;
    try {
      await apiFetch('/api/matches/demo/simulate', { method: 'POST' }, token);
    } catch (err: any) {
      alert(err.message);
    }
  }

  const battingTeam = match ? (match.currentInnings === 1 ? match.teamA : match.teamB) : 'India';

  return (
    <div className="min-h-screen bg-transparent text-slate-100 pb-24">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')} aria-label={`Switch to ${theme === 'dark' ? 'day' : 'night'} theme`} title={`Switch to ${theme === 'dark' ? 'day' : 'night'} theme`} className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 hover:border-emerald-400/50">
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5 text-amber-300" /> : <Moon className="h-3.5 w-3.5 text-indigo-300" />}
              <span className="hidden sm:inline">{theme === 'dark' ? 'Day' : 'Night'} mode</span>
            </button>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 font-bold text-white">
              K
            </span>
            <div>
              <h1 className="text-sm font-bold tracking-tight">Krikbuzz Live</h1>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <Radio
                  className={`h-3 w-3 ${
                    wsStatus === 'live' ? 'text-emerald-400 animate-pulse' : 'text-amber-400'
                  }`}
                />
                <span>{wsStatus === 'live' ? 'LIVE <1s' : wsStatus}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={toggleWicketAlerts}
              aria-label="Toggle wicket notifications"
              title="Wicket Alerts"
              className={`rounded-lg border px-2.5 py-1.5 text-xs flex items-center gap-1 ${
                wicketAlerts
                  ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300'
                  : 'border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              {wicketAlerts ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">Alerts</span>
            </button>

            {user?.role === 'admin' && (
              <button
                onClick={triggerAdminSimulate}
                className="rounded-lg bg-amber-500/20 border border-amber-500/40 px-2.5 py-1.5 text-xs font-medium text-amber-300 flex items-center gap-1 hover:bg-amber-500/30"
              >
                <Zap className="h-3.5 w-3.5" />
                <span>Sim Ball</span>
              </button>
            )}

            {user ? (
              <button
                onClick={logout}
                className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs hover:bg-slate-800"
              >
                {user.role === 'admin' ? <Shield className="h-3.5 w-3.5 text-amber-400" /> : <UserIcon className="h-3.5 w-3.5 text-emerald-400" />}
                <span className="max-w-[80px] truncate">{user.name}</span>
                <LogOut className="h-3 w-3 text-slate-400" />
              </button>
            ) : (
              <button
                onClick={() => setAuthModalOpen(true)}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 pt-6 space-y-5">
        <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-0 z-40 h-64 overflow-hidden" aria-label="Fan reactions">
          {floatingCheers.map((cheer) => (
            <div key={cheer.id} className="cheer-float absolute bottom-3 flex items-center gap-2 rounded-full border border-white/15 bg-slate-950/85 px-3 py-2 text-sm font-semibold text-white shadow-xl backdrop-blur" style={{ left: `${cheer.left}%`, ['--cheer-left' as string]: `${cheer.left}%` }}>
              <span className="text-xl">{cheer.emoji}</span><span className="max-w-48 truncate">{cheer.label}</span>
            </div>
          ))}
        </div>
        {cheerBanner && (
          <div role="status" aria-live="polite" className="animate-pulse rounded-2xl border border-amber-300/30 bg-gradient-to-r from-amber-500/20 via-emerald-500/15 to-sky-500/20 px-4 py-3 text-center text-sm font-extrabold tracking-wide text-amber-100 shadow-lg sm:text-base">
            🌍 {cheerBanner} 🌍
          </div>
        )}
        {isOffline && (
          <div role="alert" className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            <WifiOff className="h-4 w-4 shrink-0" />
            Offline mode: displaying cached scorecard. Live feed will auto-replay missed balls when back online.
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {error}
          </div>
        )}

        {/* Live Scoreboard Card */}
        <section aria-live="polite" className="hero-card relative overflow-hidden rounded-[28px] border border-emerald-400/20 bg-gradient-to-br from-[#143b32] via-[#11231f] to-[#111923] p-6 shadow-2xl shadow-emerald-950/40 sm:p-8">
          {loading && !scorecard ? (
            <div className="animate-pulse space-y-3">
              <div className="h-4 w-40 rounded bg-slate-800" />
              <div className="h-10 w-32 rounded bg-slate-800" />
              <div className="h-6 w-full rounded bg-slate-800" />
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="font-medium text-emerald-400">{match?.title || 'IND vs AUS · Live T10 Demo'}</span>
                <span>Innings {match?.currentInnings || 1} · Cycle #{match?.gameCycle || 1}</span>
              </div>

              <div className="mt-2 flex items-baseline justify-between">
                <div>
                  <span className="text-xs uppercase tracking-wider text-slate-400">{battingTeam}</span>
                  <div className="font-display text-5xl font-extrabold tracking-tight text-white sm:text-6xl">
                    {scorecard?.runs ?? 0}/{scorecard?.wickets ?? 0}
                    <span className="ml-2 text-lg font-normal text-slate-400">({scorecard?.overs ?? '0.0'} ov)</span>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-xs text-slate-400">CRR</div>
                  <div className="text-xl font-bold text-emerald-400">{scorecard?.runRate?.toFixed(2) ?? '0.00'}</div>
                </div>
              </div>

              {/* Recent Balls Strip */}
              <div className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-1" aria-label="Recent deliveries">
                {(scorecard?.recentBalls || []).length === 0 ? (
                  <span className="text-xs text-slate-500">Waiting for first delivery...</span>
                ) : (
                  scorecard?.recentBalls.map((b, idx) => (
                    <span
                      key={idx}
                      className={`inline-flex h-7 min-w-[28px] items-center justify-center rounded-full px-1.5 text-xs font-bold ${
                        b === 'W'
                          ? 'bg-rose-600 text-white'
                          : b === '6'
                          ? 'bg-emerald-500 text-slate-950'
                          : b === '4'
                          ? 'bg-sky-500 text-slate-950'
                          : 'bg-slate-800 text-slate-200'
                      }`}
                    >
                      {b}
                    </span>
                  ))
                )}
              </div>
            </>
          )}
        </section>

        {/* G2: AI Innings Summary Highlights */}
        {highlights.length > 0 && (
          <section className="rounded-2xl border border-indigo-500/30 bg-indigo-950/30 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-300">
              <Sparkles className="h-3.5 w-3.5" />
              AI Innings Highlights
            </div>
            <ul className="mt-2 space-y-1 text-xs text-slate-200 list-disc pl-4">
              {highlights.map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ul>
          </section>
        )}

        {/* Navigation Tabs */}
        <nav role="tablist" aria-label="Match sections" className="grid grid-cols-5 gap-1.5 rounded-2xl border border-white/10 bg-[#101820]/90 p-1.5 shadow-xl backdrop-blur">
          {(
            [
              { id: 'feed', label: 'Feed', icon: Activity },
              { id: 'predict', label: 'Predict', icon: Flame },
              { id: 'leaderboard', label: 'Ranks', icon: Trophy },
              { id: 'chat', label: 'Chat', icon: MessageSquare },
              { id: 'ask', label: 'Ask AI', icon: Sparkles },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-lg py-2 text-[11px] font-medium transition ${
                tab === id
                  ? id === 'feed' ? 'bg-rose-500 text-white shadow-lg shadow-rose-500/20'
                    : id === 'predict' ? 'bg-amber-400 text-[#211506] shadow-lg shadow-amber-500/20'
                    : id === 'leaderboard' ? 'bg-violet-500 text-white shadow-lg shadow-violet-500/20'
                    : id === 'chat' ? 'bg-sky-500 text-white shadow-lg shadow-sky-500/20'
                    : 'bg-fuchsia-500 text-white shadow-lg shadow-fuchsia-500/20'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        {/* TAB 1: LIVE BALL-BY-BALL FEED + SCORECARD */}
        {tab === 'feed' && (
          <div className="space-y-4">
            <section className="scorecard-panel overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/80">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
                <div><h2 className="text-sm font-bold">Full scorecard</h2><p className="text-[11px] text-slate-400">Batting and bowling by team</p></div>
                <div role="tablist" aria-label="Scorecard innings" className="flex rounded-xl bg-slate-950 p-1">
                  {teamScorecards.map((card) => <button key={card.innings} role="tab" aria-selected={scorecardInnings === card.innings} onClick={() => setScorecardInnings(card.innings)} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${scorecardInnings === card.innings ? 'bg-rose-600 text-white' : 'text-slate-400 hover:text-white'}`}>{card.team}</button>)}
                </div>
              </div>
              {(() => {
                const card = teamScorecards.find((item) => item.innings === scorecardInnings);
                if (!card) return <div className="p-5 text-sm text-slate-400">Loading team scorecards…</div>;
                const sc = card.scorecard;
                return <div className="p-3 sm:p-4">
                  <div className="mb-3 flex items-baseline justify-between rounded-xl bg-slate-950/70 px-3 py-2.5"><span className="font-semibold">{card.team} · Innings {card.innings}</span><span className="font-display text-lg font-extrabold">{sc.runs}/{sc.wickets} <span className="text-xs font-medium text-slate-400">({sc.overs} ov)</span></span></div>
                  <div className="grid gap-3 lg:grid-cols-2">
                    <div className="overflow-x-auto rounded-xl border border-slate-800">
                      <h3 className="bg-slate-950/70 px-3 py-2 text-xs font-bold uppercase tracking-wide text-rose-300">Batting</h3>
                      <table className="w-full min-w-[390px] text-left text-xs"><thead className="text-[10px] uppercase text-slate-500"><tr><th className="px-3 py-2">Batter</th><th className="px-2 py-2 text-right">R</th><th className="px-2 py-2 text-right">B</th><th className="px-2 py-2 text-right">4s</th><th className="px-2 py-2 text-right">6s</th><th className="px-3 py-2 text-right">SR</th></tr></thead><tbody>{sc.batters.length ? sc.batters.map((b) => <tr key={b.name} className="border-t border-slate-800/80"><td className="px-3 py-2 font-semibold">{b.name}{!b.out ? ' *' : ''}</td><td className="px-2 py-2 text-right font-bold">{b.runs}</td><td className="px-2 py-2 text-right">{b.balls}</td><td className="px-2 py-2 text-right">{b.fours}</td><td className="px-2 py-2 text-right">{b.sixes}</td><td className="px-3 py-2 text-right">{b.strikeRate.toFixed(1)}</td></tr>) : <tr><td colSpan={6} className="px-3 py-4 text-center text-slate-500">No batting figures yet</td></tr>}</tbody></table>
                      <p className="border-t border-slate-800 px-3 py-2 text-[11px] text-slate-400">Extras: {sc.extras} · Run rate: {sc.runRate.toFixed(2)}</p>
                    </div>
                    <div className="overflow-x-auto rounded-xl border border-slate-800">
                      <h3 className="bg-slate-950/70 px-3 py-2 text-xs font-bold uppercase tracking-wide text-orange-300">Bowling</h3>
                      <table className="w-full min-w-[330px] text-left text-xs"><thead className="text-[10px] uppercase text-slate-500"><tr><th className="px-3 py-2">Bowler</th><th className="px-2 py-2 text-right">O</th><th className="px-2 py-2 text-right">R</th><th className="px-2 py-2 text-right">W</th><th className="px-3 py-2 text-right">Econ</th></tr></thead><tbody>{sc.bowlers.length ? sc.bowlers.map((b) => <tr key={b.name} className="border-t border-slate-800/80"><td className="px-3 py-2 font-semibold">{b.name}</td><td className="px-2 py-2 text-right">{b.overs}</td><td className="px-2 py-2 text-right">{b.runsConceded}</td><td className="px-2 py-2 text-right font-bold">{b.wickets}</td><td className="px-3 py-2 text-right">{b.economy.toFixed(2)}</td></tr>) : <tr><td colSpan={5} className="px-3 py-4 text-center text-slate-500">No bowling figures yet</td></tr>}</tbody></table>
                    </div>
                  </div>
                </div>;
              })()}
            </section>
            {scorecard && scorecard.batters.length > 0 && (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-3.5 text-xs">
                <div className="font-semibold text-slate-300 mb-2">Top Batters &amp; Bowlers</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    {scorecard.batters.slice(0, 4).map((b) => (
                      <div key={b.name} className="flex justify-between text-slate-300">
                        <span>{b.name}{!b.out ? '*' : ''}</span>
                        <span className="font-mono text-slate-100">{b.runs} ({b.balls})</span>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-1 border-t sm:border-t-0 sm:border-l border-slate-800 pt-2 sm:pt-0 sm:pl-3">
                    {scorecard.bowlers.slice(0, 4).map((bw) => (
                      <div key={bw.name} className="flex justify-between text-slate-300">
                        <span>{bw.name}</span>
                        <span className="font-mono text-slate-100">{bw.wickets}/{bw.runsConceded} ({bw.overs})</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-2.5">
              {balls.length === 0 ? (
                <div className="rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center text-sm text-slate-400">
                  Waiting for live deliveries...
                </div>
              ) : (
                balls.map((b) => (
                  <article key={b.seq} className="rounded-xl border border-slate-800 bg-slate-900/80 p-3 flex gap-3">
                    <div className="flex flex-col items-center">
                      <span className="text-[11px] font-mono text-slate-400">{b.over}.{b.ballInOver}</span>
                      <span
                        className={`mt-1 flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold ${
                          b.isWicket
                            ? 'bg-rose-600 text-white'
                            : b.runsOffBat === 6
                            ? 'bg-emerald-500 text-slate-950'
                            : b.runsOffBat === 4
                            ? 'bg-sky-500 text-slate-950'
                            : 'bg-slate-800 text-slate-200'
                        }`}
                      >
                        {b.isWicket ? 'W' : b.extraType !== 'none' ? `${b.totalRuns}E` : b.totalRuns}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-200">
                          {b.bowler} to {b.batter}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500">#{b.seq}</span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-300">
                        {b.commentary || 'Generating AI commentary...'}
                      </p>
                    </div>
                  </article>
                ))
              )}
            </div>
          </div>
        )}

        {/* TAB 2: OVER PREDICTIONS */}
        {tab === 'predict' && (
          <section className="predict-panel space-y-4">
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold">Predict Runs in Over {predOver + 1}</h2>
                  <p className="text-xs text-slate-400">10 pts exact bucket · 3 pts adjacent bucket · Locks when over starts</p>
                </div>
                <select
                  aria-label="Select over to predict"
                  value={predOver}
                  onChange={(e) => setPredOver(Number(e.target.value))}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs"
                >
                  {Array.from({ length: match?.oversPerInnings || 10 }, (_, i) => i).map((ov) => (
                    <option key={ov} value={ov} disabled={scorecard ? ov <= scorecard.currentOver : false}>
                      Over {ov + 1} {scorecard && ov <= scorecard.currentOver ? '(Locked)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(['0-5', '6-10', '11+'] as const).map((bucket) => (
                  <button
                    key={bucket}
                    onClick={() => submitPrediction(bucket)}
                    className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 py-3 text-sm font-bold text-emerald-300 hover:bg-emerald-500/20"
                  >
                    {bucket} runs
                  </button>
                ))}
              </div>

              {predStatus && <p className="text-xs text-emerald-300">{predStatus}</p>}
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">Your Predictions</h3>
              {myPredictions.length === 0 ? (
                <p className="text-xs text-slate-500">No predictions placed yet. Pick a bucket for an upcoming over!</p>
              ) : (
                <div className="space-y-2">
                  {myPredictions.map((p) => (
                    <div key={p._id} className="flex items-center justify-between rounded-lg bg-slate-950 px-3 py-2 text-xs">
                      <span>Inn {p.innings} · Over {p.over + 1} · Picked <strong>{p.bucket}</strong></span>
                      <span className={p.scored ? 'font-bold text-emerald-400' : 'text-amber-400'}>
                        {p.scored ? `+${p.points} pts (${p.actualRuns} runs)` : 'Pending'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* TAB 3: LEADERBOARD */}
        {tab === 'leaderboard' && (
          <section className="leaderboard-panel rounded-2xl border border-slate-800 bg-slate-900 p-4">
            <h2 className="text-sm font-bold mb-3">Live Match Leaderboard</h2>
            {leaderboard.length === 0 ? (
              <p className="text-xs text-slate-500">No scores yet. Make an over prediction to top the board!</p>
            ) : (
              <div className="space-y-2">
                {leaderboard.map((row) => (
                  <div key={row.userId} className="flex items-center justify-between rounded-xl bg-slate-950 px-3 py-2.5 text-xs">
                    <div className="flex items-center gap-3">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-800 font-bold text-emerald-400">
                        {row.rank}
                      </span>
                      <div>
                        <div className="font-semibold text-slate-100">{row.name}</div>
                        <div className="text-[11px] text-slate-500">{row.predictionsCount} picks · {row.exactHits} exact</div>
                      </div>
                    </div>
                    <span className="text-sm font-extrabold text-emerald-400">{row.points} pts</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 4: FAN CHAT */}
        {tab === 'chat' && (
          <section className="chat-panel flex h-[min(620px,72vh)] min-h-[420px] flex-col rounded-2xl border border-slate-800 bg-slate-900 p-3 sm:p-5">
            <div className="mb-3 flex items-center justify-between">
              <div><h2 className="text-sm font-bold">Fan zone</h2><p className="text-[11px] text-slate-400">Live chat · AI moderated · 5 posts per 10 sec</p></div>
              <span className="rounded-full bg-emerald-400/10 px-2.5 py-1 text-[10px] font-bold uppercase text-emerald-300">Live</span>
            </div>
            <div className="mb-3 rounded-xl border border-white/10 bg-slate-950/60 p-3">
              <p className="mb-2 text-[10px] font-bold uppercase tracking-widest text-slate-400">Quick reactions</p>
              <div className="flex flex-wrap gap-2">
                {[
                  ['🔥', 'What a moment!'], ['🙌', 'Let’s go!'], ['💯', 'Hundred!'],
                  ['❤️', 'Love this game'], ['👏', 'Brilliant!'], ['😮', 'Unbelievable!'],
                ].map(([emoji, label]) => (
                  <button key={label} type="button" onClick={() => sendQuickCheer(emoji, label)} aria-label={`Send ${label}`} className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs hover:border-emerald-400/60 hover:bg-emerald-400/10">
                    {emoji} <span className="text-slate-300">{label}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="text-xs text-slate-400 mb-2">Live Fan Chat · Rate limited (5/10s) · AI Moderated</div>
            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {chat.length === 0 ? (
                <p className="text-xs text-slate-500 text-center mt-10">No messages yet. Say hello!</p>
              ) : (
                chat.map((m, i) => (
                  <div key={m.id || m._id || i} className="rounded-xl bg-slate-950 px-3 py-2 text-xs">
                    <span className="font-semibold text-emerald-400">{m.userName}: </span>
                    <span className="text-slate-200">{m.text}</span>
                  </div>
                ))
              )}
            </div>
            {chatError && <p className="mt-2 text-xs text-rose-400">{chatError}</p>}
            <form onSubmit={sendChat} className="mt-3 flex gap-2">
              <input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={user ? 'Cheer for your team...' : 'Sign in to join fan chat...'}
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={chatSending}
                className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </section>
        )}

        {/* TAB 5: ASK THE MATCH (+ VOICE BONUS) */}
        {tab === 'ask' && (
          <section className="ask-panel rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
            <div>
              <h2 className="text-sm font-bold">Ask the Match (Grounded AI)</h2>
              <p className="text-xs text-slate-400">Answers strictly from stored match data—never invents stats.</p>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {['Who is the top scorer?', 'Current score and run rate?', 'Who has the most wickets?', 'What is the weather at the stadium?'].map((q) => (
                <button
                  key={q}
                  onClick={() => askQuestion(q)}
                  className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300 hover:border-emerald-500"
                >
                  {q}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                askQuestion();
              }}
              className="flex gap-2"
            >
              <input
                value={askInput}
                onChange={(e) => setAskInput(e.target.value)}
                placeholder="Ask a stat question..."
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={startVoiceAsk}
                aria-label="Voice Ask the Match"
                title="Voice Ask"
                className={`rounded-xl border px-3 py-2 text-xs ${
                  listening
                    ? 'border-rose-500 bg-rose-500/20 text-rose-300 animate-pulse'
                    : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-emerald-500'
                }`}
              >
                {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
              <button
                type="submit"
                disabled={askLoading}
                className="rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                {askLoading ? '...' : 'Ask'}
              </button>
            </form>

            <div className="space-y-2.5 pt-1">
              {askHistory.map((item, idx) => (
                <div key={idx} className="rounded-xl bg-slate-950 p-3 text-xs space-y-1">
                  <div className="font-semibold text-emerald-400">Q: {item.q}</div>
                  <div className="text-slate-200 leading-relaxed">{item.a}</div>
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

      {/* Auth Modal */}
      {authModalOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">{authMode === 'login' ? 'Sign In' : 'Create Fan Account'}</h2>
              <button onClick={() => setAuthModalOpen(false)} className="text-xs text-slate-400 hover:text-white">
                Close
              </button>
            </div>

            <form onSubmit={handleAuthSubmit} className="space-y-3">
              {authMode === 'signup' && (
                <input
                  required
                  placeholder="Your name"
                  value={authForm.name}
                  onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs"
                />
              )}
              <input
                required
                type="email"
                placeholder="Email"
                value={authForm.email}
                onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs"
              />
              <input
                required
                type="password"
                placeholder="Password (min 6 chars)"
                value={authForm.password}
                onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs"
              />
              {authError && <p className="text-xs text-rose-400">{authError}</p>}
              <button type="submit" className="w-full rounded-xl bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-500">
                {authMode === 'login' ? 'Sign In' : 'Sign Up'}
              </button>
            </form>

            {import.meta.env.DEV && <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setAuthForm({ name: '', email: 'fan@krikbuzz.live', password: 'Fan@123' });
                }}
                className="flex-1 rounded-lg border border-slate-700 py-1.5 text-[11px] text-slate-300 hover:bg-slate-800"
              >
                Fill Demo Fan
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setAuthForm({ name: '', email: 'admin@krikbuzz.live', password: 'Admin@123' });
                }}
                className="flex-1 rounded-lg border border-amber-700/50 py-1.5 text-[11px] text-amber-300 hover:bg-slate-800"
              >
                Fill Demo Admin
              </button>
            </div>}

            <button
              onClick={() => setAuthMode(authMode === 'login' ? 'signup' : 'login')}
              className="w-full text-center text-xs text-emerald-400 hover:underline"
            >
              {authMode === 'login' ? 'New here? Create a fan account' : 'Already have an account? Sign in'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

