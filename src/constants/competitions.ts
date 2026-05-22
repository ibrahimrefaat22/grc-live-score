import type {
  Criterion,
  CompetitionTab,
  CompetitionCriteria,
  StandardCriteria,
  TabsCriteria,
} from '../types/competition';

// ── Competition Structure ──
export const COMPETITIONS_DATA: Record<string, Record<string, string[]>> = {
  'Smart Programming': {
    'Web':          ['Junior', 'Senior', 'Adult'],
    'Mobile App':   ['Junior'],
    'Scratch':      ['Discover', 'Junior'],
    'Python':       ['Junior', 'Senior', 'Adult'],
    'Cyber Shield': ['Junior', 'Senior'],
  },
  'Robotics': {
    'GO DIVE (ROV)':    ['Discover', 'Junior', 'Senior'],
    'GRC EXPO':         ['Discover', 'Junior', 'Senior', 'Adult'],
    'Billiards Game':   ['Junior'],
    'F1 Racing':        ['Junior', 'Senior', 'Adult'],
    'Line Racers':      ['Junior', 'Senior', 'Adult'],
    'Ramp Rush':        ['Junior', 'Senior', 'Adult'],
    'Tug of War':       ['Junior', 'Senior', 'Adult'],
    'Sumo Arena':       ['LEGO Mini Sumo', 'LEGO Mega Sumo', 'Open Mega Sumo Senior', 'Open Mega Sumo Adult'],
  },
};

// ── Precomputed lookups (O(1) بدل O(n)) ──
const _competitionToTab = new Map<string, string>();
const _competitionToCategories = new Map<string, string[]>();
const _allCompetitionsList: { tab: string; competition: string; category: string }[] = [];

for (const [tab, competitions] of Object.entries(COMPETITIONS_DATA)) {
  for (const [comp, categories] of Object.entries(competitions)) {
    _competitionToTab.set(comp, tab);
    _competitionToCategories.set(comp, categories);
    for (const cat of categories) {
      _allCompetitionsList.push({ tab, competition: comp, category: cat });
    }
  }
}

// ── Sanitize cache ──
const _sanitizeCache = new Map<string, string>();

export function sanitizeId(id: string): string {
  const cached = _sanitizeCache.get(id);
  if (cached) return cached;

  const result = id
    .replace(/[\/\.#$\[\]]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/[()]/g, '')
    .replace(/__+/g, '_')
    .replace(/^_|_$/g, '');

  _sanitizeCache.set(id, result);
  return result;
}

// ── Expo Criteria ──
const expoGameCriteria: Criterion[] = [
  { label: 'Creativity — Innovation and originality of the project',                            max: 30 },
  { label: 'Technical Execution — Functionality and mechanics understanding',                    max: 20 },
  { label: 'Theme Relevance — Alignment with chosen real-world problem',                         max: 20 },
  { label: 'Presentation Skills — Clear communication, confidence, and demo execution',          max: 30 },
];

const expoGameCriteriaSenior: Criterion[] = [
  { label: 'Project Proposal — Clarity and relevance of the problem and solution',               max: 10 },
  { label: 'Research & Development — Depth of research and understanding of the problem',        max: 20 },
  { label: 'Prototyping & Technical Engineering — Functionality, use of sensors/motors/software', max: 30 },
  { label: 'Innovation — Originality, creativity, and uniqueness of the idea',                   max: 20 },
  { label: 'Presentation Skills — Clear communication, confidence, and demo execution',          max: 20 },
];

const expoPosterCriteria: Criterion[] = [
  { label: 'Project Name — The name or title of your project',                                   max: 5 },
  { label: 'Key Points — The main ideas of your project in a few short points',                  max: 5 },
  { label: 'Basic Design Image — A drawing or picture of how your robot or project looks',       max: 5 },
  { label: 'Functional Diagram — A simple diagram that shows how your project works',            max: 5 },
  { label: 'Team Members — Names of all team members and what each person did',                  max: 5 },
  { label: 'Materials Used — A list of the things you used to build your project',               max: 5 },
  { label: 'Project Benefits — What is good about your project or how it helps people',          max: 5 },
  { label: 'Future Plan — What you want to add or improve in your project later',                max: 5 },
];

const expoSubmissionDiscoverJunior: Criterion[] = [
  { label: 'Project Abstract',          max: 30 },
  { label: 'PowerPoint Presentation',   max: 20 },
  { label: '2-Minute Video',            max: 10 },
];

const expoSubmissionSeniorAdult: Criterion[] = [
  { label: 'Technical Report',          max: 50 },
  { label: 'Project Abstract',          max: 20 },
  { label: 'PowerPoint Presentation',   max: 20 },
  { label: '2-Minute Video',            max: 10 },
];

const generateExpoTabs = (
  game: Criterion[],
  poster: Criterion[],
  submission: Criterion[]
): CompetitionTab[] => [
  { tabId: 'r1_game',    round: 1, title: 'R1: Game Score', max: 100, criteria: game },
  { tabId: 'r1_poster',  round: 1, title: 'R1: Poster',    max: 40,  criteria: poster },
  { tabId: 'r2_game',    round: 2, title: 'R2: Game Score', max: 100, criteria: game },
  { tabId: 'r2_poster',  round: 2, title: 'R2: Poster',    max: 40,  criteria: poster },
  { tabId: 'r3_game',    round: 3, title: 'R3: Game Score', max: 100, criteria: game },
  { tabId: 'r3_poster',  round: 3, title: 'R3: Poster',    max: 40,  criteria: poster },
  {
    tabId: 'submission',
    round: 0,
    title: 'Submission (Global)',
    max: submission.reduce((sum, item) => sum + item.max, 0),
    criteria: submission,
  },
];

// ── Criteria Data — 'kind' بدل 'type' ──
export const CRITERIA_DATA: Record<
  string,
  CompetitionCriteria | Record<string, CompetitionCriteria>
> = {
  'Web': {
    kind: 'standard',
    missions: 3,
    maxPerMission: 100,
    sections: [
      {
        title: '1- Code Completeness & Correctness',
        criteria: [
          { label: 'Task completed & code solved the problem', max: 25 },
          { label: 'Design alignment & Output accuracy',       max: 25 },
        ],
      },
      {
        title: '2- Code Quality',
        criteria: [
          { label: 'Code structure clear, logical & understandable', max: 10 },
          { label: 'Semantic names classes and ids are used',        max: 5 },
          { label: 'Code organized and readable',                    max: 5 },
        ],
      },
      {
        title: '3- Judging & Code Explanation',
        criteria: [
          { label: 'Explain the code details',     max: 10 },
          { label: "Answer judge's questions",     max: 10 },
        ],
      },
      {
        title: '4- Bonus',
        criteria: [
          { label: 'Bonus part done', max: 10 },
        ],
      },
    ],
  } as StandardCriteria,

  'Python': {
    kind: 'standard',
    missions: 3,
    maxPerMission: 100,
    sections: [
      {
        title: '1- Functionality',
        criteria: [
          { label: 'Code works correctly and solves the problem', max: 50 },
        ],
      },
      {
        title: '2- Code Quality',
        criteria: [
          { label: 'Clean, readable, and well-organized code',     max: 5 },
          { label: 'Follows Python style guidelines (PEP 8)',      max: 10 },
          { label: 'Good use of comments and variable names',      max: 5 },
        ],
      },
      {
        title: '3- Explanation',
        criteria: [
          { label: 'Team can explain their code clearly',     max: 10 },
          { label: 'Answers questions about their solution',  max: 10 },
        ],
      },
      {
        title: '4- Bonus',
        criteria: [
          { label: 'Bonus part done', max: 10 },
        ],
      },
    ],
  } as StandardCriteria,

  'Scratch': {
    kind: 'standard',
    missions: 3,
    maxPerMission: 80,
    sections: [
      {
        title: 'Game Functionality',
        criteria: [
          { label: 'Core mechanics match the original',                  max: 10 },
          { label: 'All features implemented (score, timer, etc.)',      max: 10 },
          { label: 'Bug-free performance',                               max: 5 },
        ],
      },
      {
        title: 'Programming & Logic',
        criteria: [
          { label: 'Use of correct blocks (control, logic, events)',     max: 10 },
          { label: 'Efficient and clean block structure',                max: 5 },
        ],
      },
      {
        title: 'Design & Creativity',
        criteria: [
          { label: 'Sprite/costume design',                              max: 5 },
          { label: 'Attractive backgrounds and colors',                  max: 5 },
          { label: 'Creative additions or enhancements',                 max: 5 },
        ],
      },
      {
        title: 'Sound & Interaction',
        criteria: [
          { label: 'Sounds used appropriately',                          max: 5 },
          { label: 'Good player interaction (easy to control)',          max: 5 },
        ],
      },
      {
        title: 'Project Organization',
        criteria: [
          { label: 'Variables and messages are clearly named', max: 5 },
        ],
      },
      {
        title: 'Bonus',
        criteria: [
          { label: 'Extra features, creativity, or personal touches', max: 10 },
        ],
      },
    ],
  } as StandardCriteria,

  'Mobile App': {
    kind: 'standard',
    missions: 3,
    maxPerMission: 80,
    sections: [
      {
        title: 'Task Completion',
        criteria: [
          { label: 'All major features from the given task are implemented', max: 10 },
          { label: 'Bonus features or improvements added',                  max: 5 },
        ],
      },
      {
        title: 'Functionality',
        criteria: [
          { label: 'The app runs without errors',                   max: 10 },
          { label: 'All buttons and actions perform as expected',   max: 5 },
        ],
      },
      {
        title: 'UI & Design',
        criteria: [
          { label: 'Layout closely matches the assigned reference app', max: 10 },
          { label: 'Color, font, and styling are neat and readable',    max: 5 },
        ],
      },
      {
        title: 'Coding Skills',
        criteria: [
          { label: 'Logical structure of blocks (no messy or repetitive blocks)',        max: 10 },
          { label: 'Use of advanced blocks (conditions, loops, procedures, variables)',  max: 5 },
        ],
      },
      {
        title: 'Understanding',
        criteria: [
          { label: 'Team explains how the app works and what each part does', max: 5 },
          { label: "Team answers judges' questions effectively",              max: 5 },
        ],
      },
      {
        title: 'Teamwork',
        criteria: [
          { label: 'Equal participation and effort from all members',    max: 5 },
          { label: 'Time management and independence during task',       max: 5 },
        ],
      },
    ],
  } as StandardCriteria,

  'Cyber Shield': {
    'Junior': {
      kind: 'standard',
      missions: 3,
      maxPerMission: 60,
      hasTiebreaker: true,
      tiebreakerLabel: 'Practical score (Python)',
      tiebreakerMax: 120,
      sections: [
        { missionNumber: 1, title: '1- Cyber Security MCQ Quiz', criteria: [{ label: 'Accuracy of answers (30 MCQs x 2 marks each)', max: 60 }] },
        { missionNumber: 2, title: '2- Python-Based Cyber Security Problem', criteria: [{ label: 'Correct output', max: 48 }, { label: 'Logic and approach', max: 6 }, { label: 'Code readability', max: 6 }] },
        { missionNumber: 3, title: '3- Python-Based Cyber Security Problem', criteria: [{ label: 'Correct output', max: 48 }, { label: 'Logic and approach', max: 6 }, { label: 'Code readability', max: 6 }] },
      ],
    } as StandardCriteria,
    'Senior': {
      kind: 'standard',
      missions: 3,
      maxPerMission: 60,
      hasTiebreaker: true,
      tiebreakerLabel: 'Practical score (Python + CTF)',
      tiebreakerMax: 120,
      sections: [
        { missionNumber: 1, title: '1- Cyber Security MCQ Quiz', criteria: [{ label: 'Accuracy of answers (30 MCQs x 2 marks each)', max: 60 }] },
        { missionNumber: 2, title: '2- Python-Based Cyber Security Problem', criteria: [{ label: 'Correct output', max: 48 }, { label: 'Logic and approach', max: 6 }, { label: 'Code readability', max: 6 }] },
        { missionNumber: 3, title: '3- Capture The Flag (CTF) - Kali Linux', criteria: [{ label: 'Flag', max: 40 }, { label: 'Partial Marks for Proper Methodology', max: 20 }] },
      ],
    } as StandardCriteria,
  },

  'GRC EXPO': {
    'Discover': { kind: 'tabs', tabs: generateExpoTabs(expoGameCriteria, expoPosterCriteria, expoSubmissionDiscoverJunior) } as TabsCriteria,
    'Junior':   { kind: 'tabs', tabs: generateExpoTabs(expoGameCriteria, expoPosterCriteria, expoSubmissionDiscoverJunior) } as TabsCriteria,
    'Senior':   { kind: 'tabs', tabs: generateExpoTabs(expoGameCriteriaSenior, expoPosterCriteria, expoSubmissionSeniorAdult) } as TabsCriteria,
    'Adult':    { kind: 'tabs', tabs: generateExpoTabs(expoGameCriteriaSenior, expoPosterCriteria, expoSubmissionSeniorAdult) } as TabsCriteria,
  },

  'Billiards Game': { kind: 'billiards' },
  'Ramp Rush':      { kind: 'ramp_rush' },
  'Tug of War':     { kind: 'tug_of_war' },
  'Line Racers':    { kind: 'line_racers' },
  'Sumo Arena':     { kind: 'tug_of_war' },

  // F1 Racing و GO DIVE نفس الكود الأصلي بس بـ kind: 'tabs' بدل type: 'tabs'
  // (باقي الـ criteria data نفسها بالظبط — بس غيّر type → kind)
  'F1 Racing': {
    'Junior': {
      kind: 'tabs',
      tabs: [
        { tabId: 'race', title: '🏎️ Race Score', max: 200, criteria: [
          { label: 'Lap 1 Time (seconds) — للتسجيل فقط', max: 0 }, { label: 'Lap 2 Time (seconds) — للتسجيل فقط', max: 0 },
          { label: 'Lap 3 Time (seconds) — للتسجيل فقط', max: 0 }, { label: 'False Start (count × +5 sec) — للتسجيل فقط', max: 0 },
          { label: 'Collision (count × +5 sec) — للتسجيل فقط', max: 0 }, { label: 'Prolonged Blocking (count × +5 sec) — للتسجيل فقط', max: 0 },
          { label: 'Unsafe Pit Action (count × +5 sec) — للتسجيل فقط', max: 0 },
          { label: 'Race Score (Formula: Fastest Time / Team Time × 200)', max: 200 },
        ]},
        { tabId: 'presentation', title: '🎤 Presentation Score', max: 50, criteria: [
          { label: 'Presentation Organization', max: 5 }, { label: 'Speaker Confidence', max: 5 },
          { label: 'Delivery Clarity & Tone', max: 5 }, { label: 'Audience Engagement', max: 5 },
          { label: 'Time Management', max: 5 }, { label: 'Design', max: 20 },
          { label: 'Overall Team Involvement & Shared Knowledge', max: 5 },
        ]},
      ],
    } as TabsCriteria,
    // Senior و Adult نفس الكود الأصلي بالظبط بس kind بدل type
    'Senior': { kind: 'tabs', tabs: [
      { tabId: 'pre_submission', title: '📄 Pre-Submission', max: 85, criteria: [{ label: 'Cost Analysis', max: 20 }, { label: 'Technical Report', max: 50 }, { label: 'Safety Document', max: 15 }] },
      { tabId: 'safety', title: '🛡️ Safety Check', max: 15, criteria: [{ label: 'Electrical SID sheet', max: 5 }, { label: 'Fuse calculation', max: 4 }, { label: 'Fuse placement', max: 1 }, { label: 'Components fixed', max: 1 }, { label: 'No wires out', max: 1 }, { label: 'On/Off switch', max: 1 }, { label: 'No exposed wires', max: 1 }, { label: 'No sharp edges', max: 1 }] },
      { tabId: 'race', title: '🏎️ Race Score', max: 200, criteria: [{ label: 'Lap 1 Time (seconds)', max: 0 }, { label: 'Lap 2 Time (seconds)', max: 0 }, { label: 'Lap 3 Time (seconds)', max: 0 }, { label: 'False Start', max: 0 }, { label: 'Collision', max: 0 }, { label: 'Prolonged Blocking', max: 0 }, { label: 'Unsafe Pit Action', max: 0 }, { label: 'Race Score', max: 200 }] },
      { tabId: 'presentation', title: '🎤 Presentation Score', max: 100, criteria: [{ label: 'Presentation Organization', max: 10 }, { label: 'Speaker Confidence', max: 10 }, { label: 'Delivery Clarity & Tone', max: 10 }, { label: 'Audience Engagement', max: 10 }, { label: 'Time Management', max: 10 }, { label: 'Mechanical System', max: 15 }, { label: 'Electrical System', max: 15 }, { label: 'Safety System', max: 15 }, { label: 'Team Involvement', max: 5 }] },
    ]} as TabsCriteria,
    'Adult': { kind: 'tabs', tabs: [
      { tabId: 'pre_submission', title: '📄 Pre-Submission', max: 85, criteria: [{ label: 'Cost Analysis', max: 20 }, { label: 'Technical Report', max: 50 }, { label: 'Safety Document', max: 15 }] },
      { tabId: 'safety', title: '🛡️ Safety Check', max: 15, criteria: [{ label: 'Electrical SID sheet', max: 5 }, { label: 'Fuse calculation', max: 4 }, { label: 'Fuse placement', max: 1 }, { label: 'Components fixed', max: 1 }, { label: 'No wires out', max: 1 }, { label: 'On/Off switch', max: 1 }, { label: 'No exposed wires', max: 1 }, { label: 'No sharp edges', max: 1 }] },
      { tabId: 'race', title: '🏎️ Race Score', max: 200, criteria: [{ label: 'Lap 1 Time (seconds)', max: 0 }, { label: 'Lap 2 Time (seconds)', max: 0 }, { label: 'Lap 3 Time (seconds)', max: 0 }, { label: 'False Start', max: 0 }, { label: 'Collision', max: 0 }, { label: 'Prolonged Blocking', max: 0 }, { label: 'Unsafe Pit Action', max: 0 }, { label: 'Race Score', max: 200 }] },
      { tabId: 'presentation', title: '🎤 Presentation Score', max: 100, criteria: [{ label: 'Presentation Organization', max: 10 }, { label: 'Speaker Confidence', max: 10 }, { label: 'Delivery Clarity & Tone', max: 10 }, { label: 'Audience Engagement', max: 10 }, { label: 'Time Management', max: 10 }, { label: 'Mechanical System', max: 15 }, { label: 'Electrical System', max: 15 }, { label: 'Safety System', max: 15 }, { label: 'Team Involvement', max: 5 }] },
    ]} as TabsCriteria,
  },

  'GO DIVE (ROV)': {
    'Discover': { kind: 'tabs', tabs: [
      { tabId: 'game_score', title: '🎮 Game Score', max: 200, criteria: [{ label: '1.1 — ROV captures symbol/text', max: 25 }, { label: '1.2 — ROV detects pottery', max: 25 }, { label: '1.3 — ROV inspects treasure', max: 25 }, { label: '1.4 — ROV identifies hidden symbol', max: 25 }, { label: '2.1 — Identify faulty cables', max: 40 }, { label: '2.2 — Pass 5 pipelines', max: 50 }, { label: '2.3 — Creative demo', max: 10 }] },
      { tabId: 'presentation', title: '🎤 Presentation', max: 70, criteria: [{ label: 'Design Overview', max: 5 }, { label: 'Engineering Challenges', max: 5 }, { label: 'Design Process', max: 5 }, { label: 'Technical Features', max: 5 }, { label: 'Innovation', max: 5 }, { label: 'Task Demonstrations', max: 5 }, { label: 'Safety Considerations', max: 5 }, { label: 'Teamwork', max: 5 }, { label: 'Future Improvements', max: 10 }, { label: 'Q&A', max: 20 }] },
      { tabId: 'technical_report', title: '📄 Technical Report', max: 110, criteria: [{ label: 'Document Specifications', max: 10 }, { label: 'Design Overview', max: 10 }, { label: 'System Components', max: 10 }, { label: 'Electrical System', max: 10 }, { label: 'Control System', max: 10 }, { label: 'Buoyancy', max: 10 }, { label: 'Task Completion', max: 10 }, { label: 'Safety Measures', max: 10 }, { label: 'Testing', max: 10 }, { label: 'Challenges', max: 10 }, { label: 'Conclusion', max: 10 }] },
      { tabId: 'safety', title: '🛡️ Safety', max: 20, criteria: [{ label: 'Items secure', max: 3 }, { label: 'Tether fixed', max: 3 }, { label: 'No exposed motors', max: 3 }, { label: 'No exposed wires', max: 3 }, { label: 'Components sealed', max: 2 }, { label: 'Splices sealed', max: 2 }, { label: 'Fuse installed', max: 2 }, { label: 'Enclosure covered', max: 2 }] },
    ]} as TabsCriteria,
    'Junior': { kind: 'tabs', tabs: [
      { tabId: 'game_score', title: '🎮 Game Score', max: 200, criteria: [{ label: '1.1 — Capture symbol/attach device', max: 25 }, { label: '1.2 — Detect pottery', max: 25 }, { label: '1.3 — Inspect treasure', max: 25 }, { label: '1.4 — Identify symbol', max: 25 }, { label: '2.1a — Count squares', max: 5 }, { label: '2.1b — Algae percentage', max: 10 }, { label: '2.1c — Estimate old image', max: 5 }, { label: '2.1d — Determine trend', max: 10 }, { label: '2.2a — Collect Sample 1', max: 15 }, { label: '2.2b — Collect Sample 2', max: 15 }, { label: '2.2c — Identify diseases', max: 5 }, { label: '2.2 Penalty — Sample lost (-5 pts)', max: 50, isPenalty: true, penaltyMultiplier: 1 }, { label: '2.3a — Insert rope', max: 10 }, { label: '2.3b — Place PVC cube', max: 15 }, { label: '2.4 — Creative demo', max: 10 }] },
      { tabId: 'presentation', title: '🎤 Presentation', max: 70, criteria: [{ label: 'Design Overview', max: 5 }, { label: 'Engineering Challenges', max: 5 }, { label: 'Design Process', max: 5 }, { label: 'Technical Features', max: 5 }, { label: 'Innovation', max: 5 }, { label: 'Task Demonstrations', max: 5 }, { label: 'Safety', max: 5 }, { label: 'Teamwork', max: 5 }, { label: 'Future Improvements', max: 10 }, { label: 'Q&A', max: 20 }] },
      { tabId: 'technical_report', title: '📄 Technical Report', max: 110, criteria: [{ label: 'Document Specifications', max: 10 }, { label: 'Design Overview', max: 10 }, { label: 'System Components', max: 10 }, { label: 'Electrical System', max: 10 }, { label: 'Control System', max: 10 }, { label: 'Buoyancy', max: 10 }, { label: 'Task Completion', max: 10 }, { label: 'Safety Measures', max: 10 }, { label: 'Testing', max: 10 }, { label: 'Challenges', max: 10 }, { label: 'Conclusion', max: 10 }] },
      { tabId: 'safety', title: '🛡️ Safety', max: 20, criteria: [{ label: 'Fluid power approved', max: 4 }, { label: 'Items secure', max: 1 }, { label: 'Hazardous items protected', max: 1 }, { label: 'No sharp edges', max: 1 }, { label: 'SID matches components', max: 1 }, { label: 'On/Off switch', max: 1 }, { label: 'Electrical SID sheet', max: 1 }, { label: 'Fuse calculation', max: 1 }, { label: 'Fuse calculated correctly', max: 1 }, { label: 'Tether fixed', max: 1 }, { label: 'No exposed motors', max: 1 }, { label: 'No exposed wires', max: 1 }, { label: 'Components sealed', max: 1 }, { label: 'Splices sealed', max: 1 }, { label: 'Fuse installed', max: 1 }, { label: 'Enclosure covered', max: 1 }, { label: '220V separated from DC', max: 1 }] },
    ]} as TabsCriteria,
    'Senior': { kind: 'tabs', tabs: [
      { tabId: 'game_score', title: '🎮 Game Score', max: 300, criteria: [{ label: '1.1 — Capture symbol/attach device', max: 30 }, { label: '1.2 — Detect pottery', max: 25 }, { label: '1.3 — Inspect treasure', max: 25 }, { label: '1.4a — Measuring one gate', max: 10 }, { label: '1.4b — Measuring both gates', max: 20 }, { label: '1.4c — AI recognition', max: 10 }, { label: '1.4d — Manual recognition', max: 20 }, { label: '2.1a — Count squares', max: 5 }, { label: '2.1b — Algae percentage', max: 10 }, { label: '2.1c — Estimate old image', max: 5 }, { label: '2.1d — Determine trend', max: 10 }, { label: '2.2a — Collect Sample 1', max: 15 }, { label: '2.2b — Collect Sample 2', max: 15 }, { label: '2.2c — Identify diseases', max: 5 }, { label: '2.2 Penalty — Sample lost (-5 pts)', max: 50, isPenalty: true, penaltyMultiplier: 1 }, { label: '2.3a — Insert rope', max: 10 }, { label: '2.3b — Build fence', max: 25 }, { label: '3.1a — Identify faulty cable', max: 10 }, { label: '3.1b — Remove faulty cable', max: 10 }, { label: '3.1c — Install new cable', max: 20 }, { label: '3.2 — Pass 3 rings', max: 30 }, { label: '3.3a — Locate lost cable', max: 10 }, { label: '3.3b — Retrieve cable', max: 20 }] },
      { tabId: 'presentation', title: '🎤 Presentation', max: 70, criteria: [{ label: 'Design Overview', max: 5 }, { label: 'Engineering Challenges', max: 5 }, { label: 'Design Process', max: 5 }, { label: 'Technical Features', max: 5 }, { label: 'Innovation', max: 5 }, { label: 'Task Demonstrations', max: 5 }, { label: 'Safety', max: 5 }, { label: 'Teamwork', max: 5 }, { label: 'Future Improvements', max: 10 }, { label: 'Q&A', max: 20 }] },
      { tabId: 'technical_report', title: '📄 Technical Report', max: 110, criteria: [{ label: 'Document Specifications', max: 10 }, { label: 'Design Overview', max: 10 }, { label: 'System Components', max: 10 }, { label: 'Electrical System', max: 10 }, { label: 'Control System', max: 10 }, { label: 'Buoyancy', max: 10 }, { label: 'Task Completion', max: 10 }, { label: 'Safety Measures', max: 10 }, { label: 'Testing', max: 10 }, { label: 'Challenges', max: 10 }, { label: 'Conclusion', max: 10 }] },
      { tabId: 'safety', title: '🛡️ Safety', max: 20, criteria: [{ label: 'Fluid power approved', max: 4 }, { label: 'Items secure', max: 1 }, { label: 'Hazardous items protected', max: 1 }, { label: 'No sharp edges', max: 1 }, { label: 'SID matches components', max: 1 }, { label: 'On/Off switch', max: 1 }, { label: 'Electrical SID sheet', max: 1 }, { label: 'Fuse calculation', max: 1 }, { label: 'Fuse calculated correctly', max: 1 }, { label: 'Tether fixed', max: 1 }, { label: 'No exposed motors', max: 1 }, { label: 'No exposed wires', max: 1 }, { label: 'Components sealed', max: 1 }, { label: 'Splices sealed', max: 1 }, { label: 'Fuse installed', max: 1 }, { label: 'Enclosure covered', max: 1 }, { label: '220V separated from DC', max: 1 }] },
    ]} as TabsCriteria,
  },
};

// ── Helper Functions — O(1) lookups ──
export function getCriteriaForJudge(
  competition: string,
  category?: string
): CompetitionCriteria | null {
  const compData = CRITERIA_DATA[competition];
  if (!compData) return null;

  if ('kind' in compData) return compData as CompetitionCriteria;

  if (category) {
    const catData = (compData as Record<string, CompetitionCriteria>)[category];
    return catData ?? null;
  }

  return null;
}

export function getAllCompetitionsList() {
  return _allCompetitionsList;
}

export function getTabForCompetition(competition: string): string | null {
  return _competitionToTab.get(competition) ?? null;
}

export function getCategoriesForCompetition(competition: string): string[] {
  return _competitionToCategories.get(competition) ?? [];
}