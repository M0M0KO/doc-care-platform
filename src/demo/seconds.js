import { newCareId } from '../core/records.js';
import { state } from '../data/store.js';
import { CRS_R_FIELDS } from '../features/assessments/scoring.js';

function seedSeconds(t) {
  const observed = (zh, en, count, flag = 1) => ({ text: [zh, en], count, flag });
  const skip = { flag: 3 };
  const eyes = observed('间歇睁眼，视线不定。', 'Eyes open intermittently, gaze shifts.', '', 4);
  const alert = observed(
    '能保持睁眼，注意偶有中断。',
    'Eyes remain open with brief lapses of attention.',
    '',
    4,
  );
  const none = observed(
    '未重复执行同一指令。',
    'No repeated response to a command.',
    '0/3 · 0/3 · 0/3 · 0/3',
    2,
  );
  const follows = observed(
    '能按指令握手、抬眼。',
    'Squeezed a hand and looked up on command.',
    '3/3 · 3/3',
  );
  const tracks = observed(
    '眼睛跟着镜子移动，每次至少 2 秒。',
    'Followed a moving mirror for at least 2 seconds each time.',
    '3/4',
  );
  const noTrack = observed('未见持续追视。', 'No sustained visual tracking.', '0/4', 2);
  const fixes = observed(
    '能看向镜子并注视至少 2 秒。',
    'Held gaze on the mirror for at least 2 seconds.',
    '2/4',
  );
  const noFix = observed('未见稳定注视。', 'No sustained fixation.', '0/4', 2);
  const noLoc = observed('未见定位或预期反应。', 'No localization or anticipation.', '0/2', 2);
  const quiet = observed('未观察到有明确目标的动作。', 'No goal-directed movements observed.', '0', 2);
  const reaches = observed('主动拉起被单。', 'Pulled up the sheet.', '1');
  const awake = observed(
    '自发睁眼，约占评估时间的 50–75%。',
    'Spontaneous eye opening for 50–75% of the session.',
  );
  const brief = observed(
    '听到声音后睁眼，约占评估时间的 25–50%。',
    'Eyes open after sound for 25–50% of the session.',
  );
  const form = (score, state, cn, en, items) => ({
    score,
    seconds: { sample: true, state, summary: [cn, en], items },
  });
  const uws = form(
    1,
    'UWS',
    '能睁眼，这次未记录到稳定注视或遵嘱动作。',
    'Eyes opened without consistent fixation or command following.',
    [eyes, none, skip, noTrack, noFix, noLoc, quiet, brief],
  );
  const fixation = form(
    3,
    'MCS−',
    '能把视线停留在镜子上，未见持续追视。',
    'Looked at the mirror without sustained tracking.',
    [eyes, none, skip, noTrack, fixes, noLoc, quiet, awake],
  );
  const pursuit = form(
    4,
    'MCS−',
    '能跟随移动的镜子，尚未重复做出指令要求的动作。',
    'Tracked the mirror without repeated responses to commands.',
    [eyes, none, skip, tracks, fixes, noLoc, quiet, awake],
  );
  const commands = form(
    6,
    'MCS+',
    '能按要求做动作，回答问题还不稳定。',
    'Followed commands but responses to questions varied.',
    [
      alert,
      follows,
      observed(
        '5 个问题中有 2 次回应，答对 1 题。',
        'Responded twice and answered one question correctly.',
        '2/5',
        2,
      ),
      tracks,
      fixes,
      skip,
      reaches,
      awake,
    ],
  );
  const communication = form(
    8,
    'EMCS',
    '用点头和摇头回答问题，5 题均答对。',
    'Answered all five questions correctly by nodding or shaking the head.',
    [
      alert,
      follows,
      observed('能准确表达是和否。', 'Reliable yes/no responses.', '5/5'),
      tracks,
      fixes,
      skip,
      reaches,
      awake,
    ],
  );
  const locating = form(
    2,
    'MCS−',
    '一次用另一只手触碰了刺激部位。',
    'Touched the stimulation site with the opposite hand once.',
    [
      eyes,
      none,
      skip,
      noTrack,
      noFix,
      observed(
        '左侧定位一次，未见预期反应。',
        'Localized on the left once without anticipation.',
        '1/2',
      ),
      quiet,
      brief,
    ],
  );
  const pairs = [
    [fixation, pursuit],
    [
      locating,
      {
        ...pursuit,
        seconds: {
          ...pursuit.seconds,
          items: [eyes, none, skip, tracks, fixes, locating.seconds.items[5], quiet, awake],
        },
      },
    ],
    [uws, uws],
    [pursuit, commands],
    [commands, communication],
  ];
  const changed = [];
  pairs.forEach(([before, now], i) => {
    const id = 'DOC-000' + (i + 1);
    const r = state.assessments.find(
      (a) => a.patientId === id && a.id === 'ASSESS-' + String(6 * (i + 1)).padStart(4, '0'),
    );
    if (
      !r ||
      r.type !== 'SECONDs' ||
      r.score !== 4 ||
      r.seconds ||
      r.notes ||
      r.index != null ||
      r.evidence !== 'SECONDs' ||
      r.reviewDate ||
      r.reviewer ||
      !['康复科', 'Rehabilitation team'].includes(r.examiner) ||
      !['专业评估表', 'Assessment form'].includes(r.source) ||
      !state.imaging.visits.some((v) => v.patientId === id && v.id === r.visitId && v.date === r.date)
    )
      return;
    // Keep paired fictional scores consistent. Never replace a transcribed or edited CRS-R.
    const paired = {
      2: [
        [1, 1, 2, 1, 0, 2],
        [1, 1, 2, 1, 0, 2],
        [1, 1, 2, 1, 0, 2],
      ],
      3: [
        [2, 3, 3, 1, 0, 2],
        [3, 3, 4, 1, 0, 2],
        [4, 3, 4, 1, 0, 2],
      ],
      4: [
        [3, 3, 4, 1, 0, 2],
        [4, 3, 4, 2, 1, 2],
        [4, 3, 4, 2, 2, 2],
      ],
    };
    if (paired[i])
      paired[i].forEach((scores, j) => {
        const a = state.assessments.find(
          (x) => x.id === 'ASSESS-' + String(i * 6 + j + 3).padStart(4, '0'),
        );
        if (
          !a ||
          a.patientId !== id ||
          a.visitId !== r.visitId ||
          a.type !== 'CRS-R' ||
          a.evidence !== 'CRS-R' ||
          a.examiner !== r.examiner ||
          a.source !== r.source ||
          a.notes ||
          a.reviewer ||
          a.reviewDate
        )
          return;
        const old = [
          [1, 1, 2, 1, 0, 2],
          [2, 2, 2, 1, 0, 2],
          [2, 2, 3, 1, 0, 2],
        ][j];
        if (CRS_R_FIELDS.every(([key], k) => a.scores?.[key] === old[k]))
          a.scores = Object.fromEntries(CRS_R_FIELDS.map(([key], k) => [key, scores[k]]));
      });
    r.examiner = t('康复科 · 林医生（模拟）', 'Rehabilitation · Dr Lin (demo)');
    const previous = new Date(Date.parse(r.date) - 3 * 86400000).toISOString().slice(0, 10);
    if (
      !state.assessments.some((a) => a.patientId === id && a.type === 'SECONDs' && a.date === previous)
    ) {
      const earlier = {
        ...r,
        ...before,
        id: newCareId('ASSESS', state.assessments),
        date: previous,
        time: '',
        reviewed: true,
        sampleCheck: false,
      };
      state.assessments.push(earlier);
    }
    Object.assign(r, now);
    changed.push([id, r.visitId]);
  });
  return changed;
}
export { seedSeconds };
