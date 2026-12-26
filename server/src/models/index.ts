import mongoose, { Schema, Document } from 'mongoose';

export interface IUser extends Document {
  email: string;
  passwordHash: string;
  name: string;
  role: 'fan' | 'admin';
  createdAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    role: { type: String, enum: ['fan', 'admin'], default: 'fan' },
  },
  { timestamps: true }
);

export interface IMatch extends Document {
  matchId: string;
  title: string;
  teamA: string;
  teamB: string;
  oversPerInnings: number;
  status: 'live' | 'completed';
  gameCycle: number;
  currentInnings: 1 | 2;
  lastSeq: number;
  inningsSummary: string[];
}

const MatchSchema = new Schema<IMatch>(
  {
    matchId: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true },
    teamA: { type: String, required: true },
    teamB: { type: String, required: true },
    oversPerInnings: { type: Number, default: 10 },
    status: { type: String, enum: ['live', 'completed'], default: 'live' },
    gameCycle: { type: Number, default: 1 },
    currentInnings: { type: Number, enum: [1, 2], default: 1 },
    lastSeq: { type: Number, default: 0 },
    inningsSummary: { type: [String], default: [] },
  },
  { timestamps: true }
);

export type ExtraType = 'none' | 'wide' | 'noball' | 'bye' | 'legbye';

export interface IBall extends Document {
  matchId: string;
  gameCycle: number;
  seq: number;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  isLegal: boolean;
  runsOffBat: number;
  extras: number;
  extraType: ExtraType;
  totalRuns: number;
  isWicket: boolean;
  wicketType?: string;
  batter: string;
  bowler: string;
  commentary?: string;
  createdAt: Date;
}

const BallSchema = new Schema<IBall>(
  {
    matchId: { type: String, required: true },
    gameCycle: { type: Number, required: true, default: 1 },
    seq: { type: Number, required: true },
    innings: { type: Number, enum: [1, 2], required: true },
    over: { type: Number, required: true },
    ballInOver: { type: Number, required: true },
    isLegal: { type: Boolean, required: true },
    runsOffBat: { type: Number, required: true, default: 0 },
    extras: { type: Number, required: true, default: 0 },
    extraType: { type: String, enum: ['none', 'wide', 'noball', 'bye', 'legbye'], default: 'none' },
    totalRuns: { type: Number, required: true },
    isWicket: { type: Boolean, required: true, default: false },
    wicketType: { type: String },
    batter: { type: String, required: true },
    bowler: { type: String, required: true },
    commentary: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

BallSchema.index({ matchId: 1, seq: 1 }, { unique: true });
BallSchema.index({ matchId: 1, gameCycle: 1, innings: 1, over: 1 });

export type RunsBucket = '0-5' | '6-10' | '11+';

export interface IPrediction extends Document {
  matchId: string;
  gameCycle: number;
  userId: mongoose.Types.ObjectId;
  userName: string;
  innings: 1 | 2;
  over: number;
  bucket: RunsBucket;
  points: number;
  scored: boolean;
  actualRuns?: number;
}

const PredictionSchema = new Schema<IPrediction>(
  {
    matchId: { type: String, required: true },
    gameCycle: { type: Number, required: true, default: 1 },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    userName: { type: String, required: true },
    innings: { type: Number, enum: [1, 2], required: true },
    over: { type: Number, required: true },
    bucket: { type: String, enum: ['0-5', '6-10', '11+'], required: true },
    points: { type: Number, default: 0 },
    scored: { type: Boolean, default: false },
    actualRuns: { type: Number },
  },
  { timestamps: true }
);

PredictionSchema.index(
  { matchId: 1, gameCycle: 1, userId: 1, innings: 1, over: 1 },
  { unique: true }
);

export interface IChatMessage extends Document {
  matchId: string;
  userId: mongoose.Types.ObjectId;
  userName: string;
  text: string;
  createdAt: Date;
}

const ChatMessageSchema = new Schema<IChatMessage>(
  {
    matchId: { type: String, required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    userName: { type: String, required: true },
    text: { type: String, required: true, maxlength: 500 },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export const User = mongoose.model<IUser>('User', UserSchema);
export const Match = mongoose.model<IMatch>('Match', MatchSchema);
export const Ball = mongoose.model<IBall>('Ball', BallSchema);
export const Prediction = mongoose.model<IPrediction>('Prediction', PredictionSchema);
export const ChatMessage = mongoose.model<IChatMessage>('ChatMessage', ChatMessageSchema);
