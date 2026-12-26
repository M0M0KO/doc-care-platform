import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { initialState } from '../../src/data/defaults.js';
import { agentTask, defaultAgents } from '../../scripts/care-agents.mjs';
import { compose, signReport } from '../../src/features/agents/releases.js';
import { patientContext } from '../../src/features/agents/patient-context.js';
import { compute } from '../../src/features/raw/compute.js';
import { methods } from '../../src/features/raw/methods.js';
import { eegExample } from '../../src/features/raw/eeg.js';
import { imageExample, encodeNifti } from '../../src/features/raw/nifti.js';
import { diffusionExample } from '../../src/features/raw/diffusion.js';
import { acceptReview, reviewsFor } from '../../src/features/raw/reviews.js';

function demo() {
  const data = initialState();
  const patient = data.patients.find((p) => p.id === 'DOC-0001');
  const visit = data.imaging.visits.find((v) => v.patientId === patient.id);
  return { data, patient, visit };
}
const approval = { confirmed: true, sample: true, reviewer: 'demo-reviewer', at: '2026-11-10 12:00' };

test('file and built-in inputs take the same analysis path, including gzip and gradient checks', async () => {
  const d = diffusionExample();
  for (const kind of Object.keys(methods)) {
    const file =
      kind === 'eeg'
        ? new File([eegExample()], 'private.EDF')
        : new File(
            [gzipSync(kind === 'diffusion' ? encodeNifti(d.shape, d.data) : imageExample(kind))],
            'sample.nii.gz',
          );
    const input = {
      kind,
      sample: false,
      file,
      bval: new File([d.bval], 'sample.bval'),
      bvec: new File([d.bvec], 'sample.bvec'),
    };
    const result = await compute(input);
    assert.equal(result.blocked, false);
    assert.deepEqual(result.metrics, (await compute({ kind, sample: true })).metrics);
    if (kind === 'diffusion')
      await assert.rejects(compute({ ...input, bval: new File(['0'], 'sample.bval') }));
  }
  await assert.rejects(
    compute({ kind: 'rest', sample: false, file: new File([new Uint8Array(12)], 'bad.nii.gz') }),
    /gzip/,
  );
  await assert.rejects(
    compute({ kind: 'eeg', sample: false, file: new File([eegExample().slice(0, 512)], 'broken.edf') }),
  );
});

test('only checked measurements follow their visit into a new report version', async () => {
  const { patient, visit, data } = demo();
  const draft = () => compose(data, patient.id, visit.id);
  const sign = (token) =>
    signReport(
      data,
      patient.id,
      visit.id,
      { ref: 'staff' },
      { token, confirmed: true, brief: '家属简报', physician: '审核医生' },
    );
  const old = draft().token;
  const result = await compute({ kind: 'eeg', sample: true });
  const submit = { ...approval, result, kind: 'eeg' };
  assert.equal(acceptReview(patient, visit, { ...submit, confirmed: false }), false);
  assert.equal(acceptReview(patient, visit, { ...submit, result: { ...result, blocked: true } }), false);
  assert.equal(acceptReview({ ...patient, archivedAt: 'today' }, visit, submit), false);
  assert.equal(acceptReview(patient, { ...visit, patientId: 'another' }, submit), false);
  assert.equal(draft().token, old);
  assert.equal(acceptReview(patient, visit, submit), true);
  assert.equal(reviewsFor(patient, { ...visit, id: 'another' }).length, 0);
  assert.equal(sign(old), 'outdated');
  const row = draft().ready.find((r) => r.key === 'local-eeg');
  assert.ok(row.findings.some((line) => line.includes('10 Hz')));
  assert.equal(sign(draft().token), '');
  const snapshot = JSON.stringify(draft().latest);
  assert.equal(acceptReview(patient, visit, submit), true);
  assert.equal(draft().current, true);
  assert.equal(
    acceptReview(patient, visit, {
      ...submit,
      kind: 'pet',
      result: await compute({ kind: 'pet', sample: true }),
    }),
    true,
  );
  assert.equal(draft().version, 2);
  assert.deepEqual(
    draft().changes.map((r) => r.after.key),
    ['local-pet'],
  );
  assert.equal(JSON.stringify(draft().latest), snapshot);
  assert.equal(patient.signalReviews.length, 2);
  patient.signalReviews[0].method = 'retired';
  assert.equal(draft().current, false);
  assert.equal(draft().changes.find((r) => r.before?.key === 'local-eeg').after.status, 'missing');
  assert.doesNotMatch(
    JSON.stringify(patient.signalReviews),
    /"(?:fileName|pixels|preview|chart|series|sliceData)":/i,
  );
});

test('model projection requires both an explicit opt-in and the current checked object in scope', async () => {
  const { patient, visit, data } = demo();
  const context = (include, scope = 'eeg', lang = 'zh', source = data) =>
    patientContext(source, patient.id, visit.id, [scope], lang, include);
  const baseline = context(true);
  for (const kind of Object.keys(methods)) {
    assert.equal(
      acceptReview(patient, visit, { ...approval, kind, result: await compute({ kind, sample: true }) }),
      true,
    );
  }
  assert.deepEqual(context(false), baseline);
  assert.deepEqual(context(true, 'eeg', 'zh', structuredClone(data)), baseline);
  for (const language of ['zh', 'en']) {
    for (const id of new Set(Object.values(methods).map((m) => m.scope))) {
      const projection = context(true, id, language);
      assert.deepEqual(Object.keys(projection), [id]);
      assert.match(JSON.stringify(projection), /已人工核对的本机计算|Reviewed local metrics/);
      assert.doesNotMatch(JSON.stringify(projection), /demo-reviewer|DOC-0001/);
      assert.ok(agentTask({ id, language, question: 'demo', context: projection }, defaultAgents()), id);
    }
  }
  assert.match(JSON.stringify(context(true)), /10 Hz/);
  assert.ok(JSON.stringify(context(true)).includes(patient.signalReviews[0].metrics.at(-1)[0]));
  assert.doesNotMatch(JSON.stringify(context(true, 'structural')), /10 Hz/);
  patient.signalReviews[0].metrics[0][2] = 'tampered';
  assert.deepEqual(context(true), baseline);
});
