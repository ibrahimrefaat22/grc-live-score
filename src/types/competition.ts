// ═══════════════════════════════════════
// Criterion Types
// ═══════════════════════════════════════
export interface Criterion {
  label: string;
  max: number;
  isPenalty?: boolean;
  penaltyMultiplier?: number;
}

export interface Section {
  missionNumber?: number;
  title: string;
  criteria: Criterion[];
}

export interface CompetitionTab {
  tabId: string;
  round?: number;
  title: string;
  max: number;
  criteria: Criterion[];
}

// ═══════════════════════════════════════
// Competition Criteria Types
// ═══════════════════════════════════════
export interface StandardCriteria {
  missions: number;
  maxPerMission: number;
  hasTiebreaker?: boolean;
  tiebreakerLabel?: string;
  tiebreakerMax?: number;
  sections: Section[];
}

export interface TabsCriteria {
  type: 'tabs';
  tabs: CompetitionTab[];
}

export interface BilliardsCriteria {
  type: 'billiards';
}

export interface RampRushCriteria {
  type: 'ramp_rush';
}

export interface TugOfWarCriteria {
  type: 'tug_of_war';
}

export interface LineRacersCriteria {
  type: 'line_racers';
}

export type CompetitionCriteria =
  | StandardCriteria
  | TabsCriteria
  | BilliardsCriteria
  | RampRushCriteria
  | TugOfWarCriteria
  | LineRacersCriteria;

// ═══════════════════════════════════════
// User Types
// ═══════════════════════════════════════
export interface UserProfile {
  uid: string;
  role: 'admin' | 'judge';
  name: string;
  email?: string;
  disabled?: boolean;
  assignedCompetition?: string;
  assignedCategory?: string;
  assignedRound?: number;
  createdAt?: any;
  createdBy?: string;
}

// ═══════════════════════════════════════
// Team & Score Types
// ═══════════════════════════════════════
export interface TeamData {
  id: string;
  teamName: string;
  teamNumber?: string;
  score?: number | null;
  lastUpdated?: any;
  updatedBy?: string;
  missions?: any;
  map1Score?: number | null;
  map2Score?: number | null;
  [key: string]: any;
}

export interface MissionData {
  missionNumber?: number;
  criteria?: Record<string, number>;
  total?: number;
  locked?: boolean;
  updatedBy?: string;
  lastUpdated?: any;
}

export interface AuditEntry {
  id?: string;
  judgeName?: string;
  judgeId?: string;
  competition?: string;
  category?: string;
  teamName?: string;
  action?: string;
  oldScore?: number | null;
  newScore?: number | null;
  mission?: number | string;
  tab?: string;
  winnerName?: string;
  timestamp?: any;
}

// ═══════════════════════════════════════
// Match Records
// ═══════════════════════════════════════
export interface BilliardsMatch {
  matchId: string;
  round: string;
  team1Id: string;
  team1Name: string;
  team1Score: number;
  team1Stats: {
    ballsPocketed: number;
    eightBall: boolean;
    timeRemaining: number;
    penalties: {
      earlyEightBall: string;
      excessiveContact: string;
      manualInterference: string;
      blockOpponent: string;
    };
  };
  team2Id: string;
  team2Name: string;
  team2Score: number;
  team2Stats: BilliardsMatch['team1Stats'];
  judgeId: string;
  judgeName: string;
  localTime: number;
}

export interface TugOfWarMatch {
  matchId: string;
  matchStage: string;
  team1Id: string;
  team1Name: string;
  team2Id: string;
  team2Name: string;
  rounds: string[];
  team1Wins: number;
  team2Wins: number;
  winnerId: string | null;
  winnerName: string;
  judgeId: string;
  judgeName: string;
  localTime: number;
}

export interface LineRacersMatch {
  matchId: string;
  map: number;
  team1Id: string | null;
  team1Name: string | null;
  team1Score: number | null;
  team2Id: string | null;
  team2Name: string | null;
  team2Score: number | null;
  judgeId: string;
  judgeName: string;
  localTime: number;
}