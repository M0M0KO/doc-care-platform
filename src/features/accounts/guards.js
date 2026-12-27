import { onLeave } from '../coordination/admin-ops.js';
import { legacyHooks } from '../../core/hooks.js';
import { currentRoute } from '../../core/navigation.js';
import { state } from '../../data/store.js';
import { CareCloud } from '../../services/demo-cloud.js';

// 捕获阶段先检查当前账号与只读范围，避免旧表单监听器在预览中执行写入。
export function installAccessGuards({
  getRole,
  activeWorkRef,
  reviewing,
  enabled,
  enter,
  allowed,
  canCall,
  canIssue,
  admin,
  familyId,
}) {
  const canBrowse = new Set([
    'rail-toggle',
    'rail-expand',
    'rail-child',
    'panel',
    'family-menu',
    'wearable-view',
    'lesson-video',
    'lesson-try',
    'guide-choice',
    'record-guide',
    'admin-view',
    'admin-menu',
    'review-next',
    'agent-open',
    'agent-edition',
    'collection-filter',
    'collection-edit',
    'language',
    'listen',
    'logout',
    'go',
    'filter',
    'clear-tasks',
    'tasks-page',
    'task',
    'timeline-filter',
    'timeline-more',
    'trajectory-view',
    'timeline-reset',
    'timeline-open',
    'timeline-sign',
    'timeline-source',
    'journey-group',
    'calendar-day',
    'calendar-month',
    'calendar-view',
    'checklist-history',
    'timeline-review',
    'read-volunteer',
    'patient',
    'patient-name',
    'patients-page',
    'all-patients',
    'case-tab',
    'report-pick',
    'old-report',
    'brief',
    'chat-report',
    'scale-detail',
    'topic',
    'service',
    'advanced-asset',
    'journey',
    'contact',
    'follow',
    'plan',
    'outcome',
    'entry',
    'upload',
    'scale',
    'visit',
    'reply',
    'new-patient',
    'simulate',
    'help-topic',
  ]);
  const browseFields =
    '#v-top .v-right #reading-size,.patient-filters select,#wearable-patient,#wearable-visit,#wearable-date,#timeline-search,#trajectory-start,#trajectory-end,#timeline-start,#timeline-end,#call-when,#review-section,#task-size,#admin-patient,#v-task-search,#v-patient-search,#professional-patient,#professional-visit,#ux-family-visit,#report-edition';
  function lockView(root) {
    if (!reviewing()) return;
    root.querySelectorAll('input,textarea,select,button').forEach((el) => {
      if (el.matches(browseFields + ', [data-action="close-dialog"]') || canBrowse.has(el.dataset.ui))
        return;
      if (el.matches('input[type=text],input:not([type]),textarea')) el.readOnly = true;
      else el.disabled = true;
    });
  }
  for (const event of ['click', 'submit', 'change', 'input'])
    document.addEventListener(
      event,
      (e) => {
        const role = getRole();
        const el = e.target,
          op = el.closest('[data-ui]')?.dataset.ui;
        const block = () => {
          e.stopImmediatePropagation();
          e.preventDefault();
        };
        if (role && !enabled(role)) {
          block();
          enter('');
          return;
        }
        if (!allowed(currentRoute())) {
          block();
          legacyHooks.render();
          return;
        }
        if (event !== 'submit' && el.matches('#v-top .v-right select#reading-size')) return;
        // 旧版的提醒设置表单和技术配置操作不再是工作人员的操作入口。
        if (
          el.closest('#care-rules-form, [data-care-action="care-rules"]') ||
          ['rules', 'agent'].includes(op) ||
          el.id === 'agent-connector-form'
        ) {
          block();
          return;
        }
        if (event === 'click' && el.id === 'cloud-read' && CareCloud.active) return;
        if (
          (role === 'staff' || role === 'volunteer') &&
          !['logout', 'language', 'back-admin'].includes(op) &&
          !el.closest('.family-profile summary') &&
          onLeave(state, activeWorkRef())
        ) {
          block();
          if (!document.getElementById('staff-away')) legacyHooks.render();
          return;
        }
        if (role === 'volunteer') {
          if (event === 'submit') {
            const note = el.id === 'vol-note' && el.dataset.uiForm === 'volNote';
            const returning = el.id === 'vol-return' && el.dataset.uiForm === 'volReturn';
            if ((!note && !returning) || !canCall(el.dataset.id, note ? el.dataset.call : '')) block();
          } else if (op) {
            if (
              ![
                'logout',
                'back-admin',
                'language',
                'vol-call',
                'vol-note',
                'vol-claim',
                'vol-return',
                'vol-section',
                'rail-toggle',
                'vol-transfer',
              ].includes(op)
            )
              block();
          } else if (
            !el.closest(
              '.family-profile summary,.vol-call-focus > summary,#vol-outline,#vol-note,[form="vol-note"],#vol-return,[form="vol-return"],[data-action="close-dialog"]',
            )
          )
            block();
          return;
        }
        if (el.closest('#assistant-records')) {
          if (!admin() || reviewing() || currentRoute() !== 'admin-assistants' || event === 'submit')
            block();
          return;
        }
        if (el.closest('#agent-settings')) {
          const inside = currentRoute() === 'admin-assistants' && el.closest('#agent-api-panel');
          if (!admin() || reviewing() || (!inside && currentRoute() !== 'admin-settings')) block();
          return;
        }
        if (el.closest('#agent-console,#agent-open-key')) {
          if (
            !admin() ||
            reviewing() ||
            currentRoute() !== 'admin-assistants' ||
            (event === 'submit' && el.id !== 'policy-editor')
          )
            block();
          return;
        }
        if (el.closest('#admin-rules,#cloud-settings,#cloud-off')) {
          if (!admin() || currentRoute() !== 'admin-settings') block();
          return;
        }
        if (op?.startsWith('research-') || el.closest('[data-research]')) {
          if (!admin() || currentRoute() !== 'admin-research' || event === 'submit') block();
          return;
        }
        if (event === 'submit') {
          if (
            (!role && el.id !== 'account-login') ||
            (role === 'admin' &&
              !(canIssue() && ['new-account', 'assignment'].includes(el.id)) &&
              !(
                !reviewing() &&
                [
                  'assignment',
                  'member-duties',
                  'team-transfer',
                  'assign-volunteer',
                  'patient-group',
                  'admin-batch',
                  'staff-leave',
                  'leave-cancel',
                  'patient-archive',
                  'coord-settings',
                  'admin-search',
                ].includes(el.id)
              ))
          ) {
            block();
            return;
          }
          if (
            role === 'family' &&
            ![
              'v-chat',
              'v-entry',
              'v-visit',
              'v-done',
              'v-daily',
              'v-help',
              'care-item',
              'care-feedback',
              'family-change',
              'family-question',
              'ux-journey-form',
              'multimodal-upload-form',
              'assessment-record-form',
              'family-response-form',
            ].includes(el.id)
          ) {
            block();
            return;
          }
          if (
            role === 'staff' &&
            ['account-login', 'v-chat', 'v-daily', 'v-help', 'family-response-form'].includes(el.id)
          ) {
            block();
            return;
          }
        }
        if (reviewing()) {
          if (event === 'click') {
            if (op && !canBrowse.has(op)) block();
            else if (el.closest('[data-action]:not([data-action="close-dialog"])')) block();
          } else if (!el.matches(browseFields)) block();
          return;
        }
        if (!role || role === 'admin') {
          if (el.closest('.family-profile summary') && admin()) return;
          if (
            event === 'click' &&
            admin() &&
            !reviewing() &&
            currentRoute() === 'admin-stats' &&
            !op &&
            el.closest('#quality67 details.q67-metric > summary, #work-stats .v-more > summary')
          )
            return;
          if (admin() && !reviewing() && el.closest('#coord-settings,#admin-search,.coord-inputs'))
            return;
          if (
            !el.closest('#account-login') &&
            ![
              'rail-toggle',
              'rail-expand',
              'rail-child',
              'language',
              'logout',
              'toggle',
              'add-account',
              'toggle-issued',
              'edit-duties',
              'volAssign',
              'account-filter',
              'role-demo',
              'admin-view',
              'admin-menu',
              'case-tab',
              'team-open',
              'team-filter',
              'team-hand',
              'team-page',
              'team-assign-vol',
              'team-clear',
              'team-profile',
              'stats-period',
              'stats-member',
              'stats-export',
              'stats-gap',
              'batch-open',
              'batch-clear',
              'leave-open',
              'leave-stop',
              'patient-archive',
              'audit-scope',
              'audit-more',
              'group-edit',
              'group-clear',
              'try-role',
            ].includes(op) &&
            !el.closest('dialog')
          )
            block();
          return;
        }
        if (!el.closest('#main,#v-top,dialog,#modal,.ux-skip')) {
          block();
          return;
        }
        if (role === 'family') {
          const bound = familyId(),
            form = el.closest('form'),
            pid = form?.dataset.patient || form?.elements.namedItem('patient')?.value;
          if (
            (form?.id === 'v-visit' && form.dataset.id !== bound) ||
            (form?.dataset.role && form.dataset.role !== 'family') ||
            (pid && pid !== bound) ||
            state.portal.patientId !== bound ||
            state.portal.mode !== 'family'
          )
            block();
        }
      },
      true,
    );

  return lockView;
}
