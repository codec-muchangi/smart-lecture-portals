import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../services/apiClient.js'
import {
  COURSES_KEY,
  COURSE_STYLES,
  ErrorCard,
  PhasePanel,
  Skeleton,
  fetchCourses,
  initials,
  renderIcon,
  trimNumber,
  useCourseFonts,
} from '../../components/courseKit.jsx'
import { formatSemester, sentenceCase, toList } from '../../utils/format.js'
import {
  ATTENDANCE_MIN,
  attendanceKey,
  downloadText,
  fullDay,
  isNotReady,
  num,
  PASS_PERCENT,
  pctText,
  performanceKey,
  pickList,
  readAssessment,
  readAssignment,
  readAttendance,
  readPerformance,
  readSession,
  standingOf,
  submissionsKey,
  toCsv,
} from '../../utils/reports.js'

/*
 * Smart Lecture Portal: lecturer Course Academic Report & Performance Ledger
 * Place at: src/pages/lecturer/LecturerReports.jsx
 *
 * Routes (see routes.jsx):
 *   /lecturer/reports/:courseId          one unit in full (the all-units page is LecturerReportsHub.jsx)
 *   /lecturer/courses/:courseId/reports  the same unit, reached from My Courses
 *   Without a course id the first course you teach is shown.
 *
 * - Renders inside AppShell, which already draws the sidebar and top bar.
 * - Reads the report contract in docs/API.md (Dashboards & reports), real field names in
 *   backend/app/schemas/report.py:
 *     GET /courses                                              assigned courses
 *     GET /courses/{id}                                         enrolled_count, credit_hours, status
 *     GET /courses/{id}/reports/attendance|performance|submissions
 *     the same three with ?student_id=...                       only when you press Inspect on a student
 * - Three views: 1. Attendance Summary (per student), 2. Assignment & Submissions (per assignment) and
 *   3. Assessment & Marks Ledger (per assessment and per student). "Inspect" opens a drawer with that one
 *   student's attendance, submissions and marks.
 * - Until the server answers, the page says so plainly and shows no figures. It never invents students,
 *   grades, letter grades, file hashes or "verified" claims. Everything is worked out from the rows the
 *   server returned, so totals reconcile with the tables. ATTENDANCE_MIN (75%) and PASS_PERCENT (50% of the
 *   weight marked so far) live in utils/reports.js.
 * - "PDF Report" opens the browser print dialog (choose Save as PDF); the page has print styles.
 */

const PAGE_SIZE = 10
const TABS = [
  { id: 'attendance', label: 'Attendance Summary', short: '1. Attendance Summary', code: 'FR-REP-01', icon: 'fact_check' },
  { id: 'submissions', label: 'Assignment & Submissions', short: '2. Assignment & Submissions', code: 'FR-REP-02', icon: 'assignment' },
  { id: 'marks', label: 'Assessment & Marks Ledger', short: '3. Assessment & Marks Ledger', code: 'FR-REP-03', icon: 'grade' },
]

const courseKey = (courseId) => ['course', courseId]
const cycleOf = (course) => [course?.academic_year, formatSemester(course?.semester)].filter(Boolean).join(' • ') || 'No term set'

function agoText(from, now) {
  const seconds = Math.max(0, Math.round((now - from) / 1000))
  if (seconds < 45) return 'just now'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  return `${Math.round(minutes / 60)}h ago`
}

function eligibilityOf(attendance) {
  if (!attendance || attendance.pct === null || !(attendance.counted > 0)) return { label: 'No records', tone: 'none' }
  if (attendance.pct < ATTENDANCE_MIN) return { label: `Below ${ATTENDANCE_MIN}%`, tone: 'risk' }
  if (attendance.pct >= 100) return { label: 'Perfect', tone: 'ok' }
  if (attendance.pct >= 90) return { label: 'Exemplary', tone: 'ok' }
  return { label: 'Good standing', tone: 'neutral' }
}

function publishOf(performance) {
  if (!performance || performance.covered === null || !(performance.covered > 0)) return { label: 'No marks yet', tone: 'none' }
  if (performance.published === null) return { label: 'Marked', tone: 'neutral' }
  if (performance.published >= performance.covered) return { label: 'Published', tone: 'ok' }
  if (performance.published > 0) return { label: 'Partly published', tone: 'warn' }
  return { label: 'Draft (hidden)', tone: 'warn' }
}

const belowAttendance = (student) => Boolean(student.attendance && student.attendance.counted > 0 && student.attendance.pct !== null && student.attendance.pct < ATTENDANCE_MIN)
const byPercentDesc = (pick) => (a, b) => (pick(b) ?? -1) - (pick(a) ?? -1) || String(a.name).localeCompare(String(b.name))

const REPORT_STYLES = `
.slpl-top { display: flex; flex-direction: column; gap: 0.75rem; }
.slpl-head { display: flex; flex-direction: column; gap: 1rem; }
.slpl-title-block { display: flex; flex-direction: column; gap: 0.5rem; min-width: 0; }
.slpl-title { font-size: 24px; line-height: 32px; font-weight: 700; letter-spacing: -0.015em; overflow-wrap: anywhere; }
.slpl-badges { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.slpl-badge { display: inline-flex; align-items: center; gap: 0.375rem; padding: 3px 10px; border-radius: 999px; background: var(--surface-high); color: var(--on-surface-variant); font-size: 11px; line-height: 16px; font-weight: 700; }
.slpl-badge.is-ok { background: var(--ok-bg); color: var(--ok); }
.slpl-badge.is-code { background: var(--primary-fixed); color: var(--on-primary-fixed); font-family: 'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace; }
.slpl-badge i { width: 6px; height: 6px; border-radius: 999px; background: currentColor; }
.slpl-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
.slpl-sync { display: inline-flex; align-items: center; gap: 0.375rem; padding: 6px 12px; border-radius: 999px; background: var(--surface-high); color: var(--on-surface-variant); font-size: 11px; line-height: 14px; font-weight: 600; white-space: nowrap; }
.slpl-sync strong { color: var(--on-surface); font-weight: 700; }
.slpl-sync .material-symbols-outlined { color: var(--tertiary); }
.slpl-pill { display: inline-flex; align-items: center; justify-content: center; gap: 0.375rem; min-height: 36px; padding: 0 14px; border: 0; border-radius: 999px; background: var(--surface-lowest); color: var(--on-surface); font: inherit; font-size: 12px; line-height: 16px; font-weight: 600; letter-spacing: 0.02em; text-decoration: none; cursor: pointer; box-shadow: 0 1px 3px rgba(30, 26, 35, 0.1); white-space: nowrap; }
.slpl-pill:hover:not(:disabled) { background: var(--surface-high); }
.slpl-pill:disabled { opacity: 0.55; cursor: default; }
.slpl-pill .material-symbols-outlined { color: var(--primary); }
.slpl-pill.is-primary { background: var(--primary); color: var(--on-primary); box-shadow: 0 2px 8px rgba(160, 50, 35, 0.25); }
.slpl-pill.is-primary:hover:not(:disabled) { background: var(--primary-container); }
.slpl-pill.is-primary .material-symbols-outlined { color: currentColor; }
.slpl-spin .material-symbols-outlined { animation: slpl-turn 0.9s linear infinite; }
@keyframes slpl-turn { to { transform: rotate(360deg); } }
.slpl-filters { display: flex; flex-direction: column; gap: 1rem; padding: 1rem; border-radius: 16px; }
.slpl-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1rem; align-items: end; }
.slpl-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.slpl-label { font-size: 11px; line-height: 14px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--on-surface-variant); }
.slpl-select { position: relative; display: flex; align-items: center; min-width: 0; }
.slpl-select select { width: 100%; height: 44px; padding: 0 36px 0 40px; border: 0; border-radius: 12px; background: var(--surface-low); color: var(--on-surface); font: inherit; font-size: 14px; font-weight: 600; appearance: none; -webkit-appearance: none; cursor: pointer; box-shadow: 0 1px 3px rgba(30, 26, 35, 0.08); text-overflow: ellipsis; }
.slpl-select.is-plain select { padding-left: 12px; }
.slpl-select select:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; background: var(--surface-lowest); }
.slpl-select .is-lead, .slpl-select .is-trail { position: absolute; top: 50%; transform: translateY(-50%); pointer-events: none; color: var(--on-surface-variant); }
.slpl-select .is-lead { left: 12px; color: var(--primary); }
.slpl-select .is-trail { right: 10px; }
.slpl-toggle { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; height: 44px; padding: 0 14px; border-radius: 12px; background: var(--surface-low); cursor: pointer; box-shadow: 0 1px 3px rgba(30, 26, 35, 0.08); font-size: 12px; font-weight: 700; color: var(--on-surface); }
.slpl-toggle:hover { background: var(--surface-mid); }
.slpl-toggle > span { display: inline-flex; align-items: center; gap: 0.5rem; min-width: 0; }
.slpl-toggle .material-symbols-outlined { color: var(--secondary); }
.slpl-toggle input { width: 16px; height: 16px; accent-color: var(--primary); cursor: pointer; flex: 0 0 auto; }
.slpl-find { display: flex; flex-direction: column; gap: 0.75rem; }
.slpl-search { position: relative; display: flex; align-items: center; width: 100%; }
.slpl-search .material-symbols-outlined { position: absolute; left: 14px; color: var(--on-surface-variant); pointer-events: none; }
.slpl-search input { width: 100%; height: 40px; padding: 0 14px 0 42px; border: 0; border-radius: 12px; background: var(--surface-low); color: var(--on-surface); font: inherit; font-size: 13px; box-shadow: 0 1px 3px rgba(30, 26, 35, 0.08); }
.slpl-search input:focus-visible { outline: 2px solid var(--primary); outline-offset: 1px; }
.slpl-count { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; font-size: 11px; line-height: 14px; font-weight: 600; color: var(--on-surface-variant); }
.slpl-count code { padding: 2px 8px; border-radius: 6px; background: var(--surface-high); color: var(--on-surface); font-family: 'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace; font-size: 13px; font-weight: 600; }
.slpl-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 1rem; }
.slpl-kpi { display: flex; flex-direction: column; justify-content: space-between; gap: 0.5rem; min-width: 0; padding: 1rem; border-radius: 16px; background: var(--surface-lowest); box-shadow: 0 1px 3px rgba(30, 26, 35, 0.08); }
.slpl-kpi:hover { box-shadow: 0 4px 14px rgba(30, 26, 35, 0.1); }
.slpl-kpi-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 0.5rem; }
.slpl-kpi-icon { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; flex: 0 0 auto; border-radius: 8px; background: var(--surface-high); color: var(--primary); }
.slpl-kpi-icon.is-alert { background: var(--primary-fixed); color: var(--on-primary-fixed); }
.slpl-kpi-value { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.25rem 0.5rem; margin-top: 4px; }
.slpl-kpi-value strong { font-size: 32px; line-height: 40px; font-weight: 700; letter-spacing: -0.02em; }
.slpl-kpi-value strong.is-primary { color: var(--primary); }
.slpl-kpi-value span { font-size: 11px; line-height: 14px; font-weight: 600; letter-spacing: 0.04em; color: var(--on-surface-variant); }
.slpl-kpi-value span.is-primary { color: var(--primary); }
.slpl-kpi-value span.is-risk { color: var(--error); }
.slpl-kpi-foot { display: flex; align-items: center; gap: 6px; font-size: 13px; line-height: 18px; color: var(--on-surface-variant); }
.slpl-kpi-foot i { width: 8px; height: 8px; flex: 0 0 auto; border-radius: 999px; background: var(--primary); }
.slpl-kpi-foot b { color: var(--primary); }
.slpl-tabs { display: flex; gap: 0.5rem; overflow-x: auto; padding-top: 4px; scrollbar-width: none; }
.slpl-tabs::-webkit-scrollbar { display: none; }
.slpl-tab { display: inline-flex; align-items: center; gap: 0.5rem; flex: 0 0 auto; padding: 10px 18px; border: 0; border-radius: 12px 12px 0 0; background: var(--surface-mid); color: var(--on-surface-variant); font: inherit; font-size: 14px; line-height: 20px; font-weight: 600; cursor: pointer; white-space: nowrap; }
.slpl-tab:hover { color: var(--on-surface); }
.slpl-tab.is-active { background: var(--surface-lowest); color: var(--primary); font-weight: 700; box-shadow: 0 -1px 4px rgba(30, 26, 35, 0.06); }
.slpl-tab code { padding: 1px 8px; border-radius: 999px; background: var(--surface-highest); color: var(--on-surface-variant); font-family: 'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace; font-size: 11px; line-height: 16px; }
.slpl-tab.is-active code { background: var(--primary-fixed); color: var(--on-primary-fixed); }
.slpl-canvas { display: flex; flex-direction: column; gap: 1.5rem; padding: 1.5rem 1rem; border-radius: 0 16px 16px 16px; background: var(--surface-lowest); box-shadow: 0 1px 3px rgba(30, 26, 35, 0.08); min-width: 0; }
.slpl-panel { display: flex; flex-direction: column; gap: 1rem; min-width: 0; }
.slpl-panel-head { display: flex; flex-direction: column; gap: 0.5rem; }
.slpl-h { font-size: 20px; line-height: 28px; font-weight: 600; letter-spacing: -0.01em; }
.slpl-sub { margin: 0; font-size: 13px; line-height: 18px; color: var(--on-surface-variant); }
.slpl-sorted { display: inline-flex; align-items: center; gap: 0.5rem; font-size: 11px; font-weight: 600; color: var(--on-surface-variant); }
.slpl-sorted b { padding: 4px 10px; border-radius: 999px; background: var(--primary-fixed); color: var(--primary); }
.slpl-tools { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
.slpl-table-wrap { width: 100%; overflow-x: auto; }
.slpl-table { width: 100%; border-collapse: separate; border-spacing: 0; text-align: left; font-size: 13px; line-height: 18px; }
.slpl-table th { padding: 12px 12px; background: var(--surface-low); color: var(--on-surface-variant); font-size: 11px; line-height: 14px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; white-space: nowrap; }
.slpl-table th:first-child { padding-left: 16px; border-radius: 12px 0 0 12px; }
.slpl-table th:last-child { padding-right: 16px; border-radius: 0 12px 12px 0; }
.slpl-table td { padding: 14px 12px; vertical-align: middle; }
.slpl-table td:first-child { padding-left: 16px; }
.slpl-table td:last-child { padding-right: 16px; }
.slpl-table tbody tr:hover td { background: rgba(250, 240, 254, 0.6); }
.slpl-table .is-num { text-align: center; }
.slpl-table .is-end { text-align: right; }
.slpl-mono { font-family: 'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace; font-size: 13px; color: var(--on-surface-variant); overflow-wrap: anywhere; }
.slpl-strong { font-weight: 700; color: var(--on-surface); }
.slpl-good { font-size: 16px; line-height: 24px; font-weight: 700; color: var(--primary); }
.slpl-bad { color: var(--error); font-weight: 700; }
.slpl-pct { font-size: 16px; line-height: 24px; font-weight: 700; color: var(--on-surface); }
.slpl-pct.is-low { color: var(--error); }
.slpl-pct.is-high { color: var(--primary); }
.slpl-person { display: flex; align-items: center; gap: 0.75rem; min-width: 0; }
.slpl-avatar { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; flex: 0 0 auto; border-radius: 999px; background: var(--surface-high); color: var(--on-surface); font-size: 12px; line-height: 16px; font-weight: 700; }
.slpl-avatar.is-warm { background: var(--primary-fixed); color: var(--on-primary-fixed); }
.slpl-avatar.is-risk { background: var(--error-container); color: var(--on-error-container); }
.slpl-who { display: flex; flex-direction: column; min-width: 0; }
.slpl-name { font-size: 16px; line-height: 22px; font-weight: 600; color: var(--on-surface); overflow-wrap: anywhere; }
.slpl-reg { font-size: 11px; line-height: 14px; font-weight: 600; color: var(--on-surface-variant); }
.slpl-tag { display: inline-flex; align-items: center; padding: 4px 10px; border-radius: 999px; background: var(--surface-high); color: var(--on-surface); font-size: 11px; line-height: 14px; font-weight: 700; white-space: nowrap; }
.slpl-tag.is-ok { background: var(--surface-high); color: var(--primary); }
.slpl-tag.is-risk { background: var(--error-container); color: var(--on-error-container); }
.slpl-tag.is-warn { background: var(--warn-bg); color: var(--warn); }
.slpl-tag.is-none { background: var(--surface-mid); color: var(--on-surface-variant); }
.slpl-inspect { display: inline-flex; align-items: center; gap: 4px; padding: 6px 12px; border: 0; border-radius: 999px; background: var(--surface-mid); color: var(--primary); font: inherit; font-size: 12px; line-height: 16px; font-weight: 700; cursor: pointer; }
.slpl-inspect:hover { background: var(--surface-highest); }
.slpl-pager { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem; font-size: 12px; color: var(--on-surface-variant); }
.slpl-note { display: flex; align-items: flex-start; gap: 0.5rem; margin: 0; padding: 0.75rem; border-radius: 12px; background: var(--surface-low); font-size: 12px; line-height: 18px; color: var(--on-surface-variant); }
.slpl-footer { display: flex; flex-direction: column; gap: 1rem; padding: 1rem; border-radius: 16px; background: var(--surface-low); }
.slpl-footer-main { display: flex; align-items: center; gap: 0.75rem; min-width: 0; }
.slpl-footer-icon { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; flex: 0 0 auto; border-radius: 8px; background: var(--surface-high); }
.slpl-footer strong { display: block; font-size: 12px; line-height: 16px; font-weight: 700; }
.slpl-footer code { display: block; font-family: 'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace; font-size: 12px; line-height: 18px; color: var(--on-surface-variant); overflow-wrap: anywhere; }
.slpl-footer p { margin: 0; font-size: 11px; line-height: 16px; font-weight: 600; color: var(--on-surface-variant); }
.slpl-drawer { position: fixed; inset: 0; z-index: 80; display: flex; justify-content: flex-end; }
.slpl-backdrop { position: absolute; inset: 0; border: 0; background: rgba(51, 47, 56, 0.4); backdrop-filter: blur(2px); cursor: pointer; }
.slpl-panel-drawer { position: relative; display: flex; flex-direction: column; gap: 1.5rem; width: 100%; max-width: 36rem; height: 100%; padding: 1.25rem 1rem; overflow-y: auto; background: var(--surface-lowest); box-shadow: -8px 0 32px rgba(30, 26, 35, 0.2); font-family: 'Plus Jakarta Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; color: var(--on-surface); animation: slpl-slide 0.22s ease-out; }
@keyframes slpl-slide { from { transform: translateX(32px); opacity: 0; } to { transform: none; opacity: 1; } }
.slpl-drawer-head { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; }
.slpl-drawer-who { display: flex; align-items: center; gap: 0.75rem; min-width: 0; }
.slpl-badge-icon { display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px; flex: 0 0 auto; border-radius: 12px; background: var(--primary); color: var(--on-primary); }
.slpl-drawer-name { display: block; font-size: 20px; line-height: 28px; font-weight: 700; overflow-wrap: anywhere; }
.slpl-close { display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; flex: 0 0 auto; border: 0; border-radius: 999px; background: var(--surface-mid); color: var(--on-surface); cursor: pointer; }
.slpl-close:hover { background: var(--surface-high); }
.slpl-standing { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 1rem; border-radius: 12px; background: var(--surface-low); }
.slpl-standing .slpl-label { display: block; }
.slpl-standing strong { display: block; font-size: 16px; line-height: 24px; font-weight: 700; }
.slpl-standing small { display: block; font-size: 12px; line-height: 18px; color: var(--on-surface-variant); }
.slpl-snap { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.5rem; }
.slpl-snap > div { display: flex; flex-direction: column; align-items: center; padding: 0.75rem 0.25rem; border-radius: 12px; background: var(--surface-mid); text-align: center; min-width: 0; }
.slpl-snap small { font-size: 11px; line-height: 14px; font-weight: 600; color: var(--on-surface-variant); }
.slpl-snap b { margin-top: 4px; font-size: 20px; line-height: 28px; font-weight: 700; color: var(--primary); overflow-wrap: anywhere; }
.slpl-snap b.is-ink { color: var(--on-surface); }
.slpl-trail-h { display: flex; align-items: center; gap: 0.5rem; margin: 0 0 0.75rem; font-size: 16px; line-height: 24px; font-weight: 600; }
.slpl-trail-h .material-symbols-outlined { color: var(--tertiary); }
.slpl-line { position: relative; display: flex; flex-direction: column; gap: 1rem; margin: 0; padding: 0 0 0 20px; list-style: none; }
.slpl-line::before { content: ''; position: absolute; left: 5px; top: 8px; bottom: 8px; width: 2px; background: var(--surface-highest); }
.slpl-line li { position: relative; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.slpl-line li::before { content: ''; position: absolute; left: -20px; top: 6px; width: 12px; height: 12px; border-radius: 999px; background: var(--surface-highest); box-shadow: 0 0 0 4px var(--surface-lowest); }
.slpl-line li.is-primary::before { background: var(--primary); }
.slpl-line li.is-tertiary::before { background: var(--tertiary); }
.slpl-line li.is-risk::before { background: var(--error); }
.slpl-line b { font-size: 14px; line-height: 20px; font-weight: 600; overflow-wrap: anywhere; }
.slpl-line span { font-size: 13px; line-height: 18px; color: var(--on-surface-variant); }
.slpl-line em { font-style: normal; font-size: 11px; line-height: 16px; font-weight: 600; color: var(--primary); }
.slpl-drawer-foot { display: flex; flex-direction: column; gap: 0.5rem; margin-top: auto; }
.slpl-drawer-actions { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 0.5rem; }
.slpl-drawer-actions a { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 10px 12px; border-radius: 12px; background: var(--surface-mid); color: var(--on-surface); font-size: 12px; line-height: 16px; font-weight: 700; text-decoration: none; }
.slpl-drawer-actions a:hover { background: var(--surface-high); }
.slpl-drawer-actions a.is-primary { background: var(--primary); color: var(--on-primary); }
.slpl-drawer-actions a.is-primary:hover { background: var(--primary-container); }
.slpl-drawer-actions a.is-primary { grid-column: 1 / -1; }
.slpl-drawer-foot p { margin: 0; text-align: center; font-size: 11px; line-height: 16px; color: var(--on-surface-variant); }
@media (min-width: 640px) {
  .slpl-find { flex-direction: row; align-items: center; justify-content: space-between; }
  .slpl-search { max-width: 28rem; }
  .slpl-panel-head { flex-direction: row; align-items: center; justify-content: space-between; }
  .slpl-drawer-actions { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .slpl-drawer-actions a.is-primary { grid-column: auto; }
}
@media (min-width: 768px) {
  .slpl-head { flex-direction: row; align-items: flex-end; justify-content: space-between; }
  .slpl-grid { grid-template-columns: repeat(12, minmax(0, 1fr)); align-items: end; }
  .slpl-grid .is-c4 { grid-column: span 4; }
  .slpl-grid .is-c3 { grid-column: span 3; }
  .slpl-grid .is-c2 { grid-column: span 2; }
  .slpl-footer { flex-direction: row; align-items: center; justify-content: space-between; }
  .slpl-canvas { padding: 1.5rem; }
  .slpl-panel-drawer { padding: 2rem; }
}
@media (min-width: 768px) and (max-width: 1279px) {
  .slpl-grid .is-c4 { grid-column: span 6; }
  .slpl-grid .is-c3 { grid-column: span 6; }
  .slpl-grid .is-c2 { grid-column: span 6; }
}
@media (max-width: 819px) {
  .slpl-table thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  .slpl-table, .slpl-table tbody, .slpl-table tr, .slpl-table td { display: block; width: 100%; }
  .slpl-table tr { margin-bottom: 0.75rem; padding: 0.5rem 0; border-radius: 12px; background: var(--surface-low); }
  .slpl-table td { display: flex; align-items: center; justify-content: space-between; gap: 1rem; padding: 6px 16px; text-align: right; }
  .slpl-table td:first-child { padding-left: 16px; }
  .slpl-table td::before { content: attr(data-label); flex: 0 0 auto; font-size: 11px; line-height: 14px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: var(--on-surface-variant); text-align: left; }
  .slpl-table td.is-first { justify-content: flex-start; text-align: left; }
  .slpl-table td.is-first::before { display: none; }
  .slpl-table .is-num, .slpl-table .is-end { text-align: right; }
  .slpl-table tbody tr:hover td { background: transparent; }
}
@media print {
  .slpl-noprint, .slpl-tabs, .slpl-drawer, .slpl-pager { display: none !important; }
  .slpl-table-wrap { overflow: visible; }
  .slpl-canvas, .slpl-kpi, .slpl-filters { box-shadow: none; }
}
@media (prefers-reduced-motion: reduce) {
  .slpl-panel-drawer, .slpl-spin .material-symbols-outlined { animation: none; }
}
`

function Table({ label, columns, rows, rowKey }) {
  return (
    <div className="slpl-table-wrap">
      <table className="slpl-table" aria-label={label}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col" className={column.align === 'center' ? 'is-num' : column.align === 'end' ? 'is-end' : ''}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map((column, index) => (
                <td key={column.key} data-label={column.label} className={`${index === 0 ? 'is-first' : ''} ${column.align === 'center' ? 'is-num' : column.align === 'end' ? 'is-end' : ''}`.trim()}>
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Person({ student, subtitle }) {
  const risk = student.standing?.tone === 'risk'
  return (
    <div className="slpl-person">
      <span className={`slpl-avatar ${risk ? 'is-risk' : 'is-warm'}`} aria-hidden="true">
        {initials(student.name)}
      </span>
      <span className="slpl-who">
        <span className="slpl-name">{student.name || 'Student'}</span>
        {subtitle && <span className="slpl-reg">{subtitle}</span>}
      </span>
    </div>
  )
}

function Pager({ total, page, onPage, noun }) {
  if (total <= PAGE_SIZE) return null
  const pages = Math.ceil(total / PAGE_SIZE)
  const safe = Math.min(page, pages)
  return (
    <div className="slpl-pager">
      <span>
        Showing {(safe - 1) * PAGE_SIZE + 1}–{Math.min(safe * PAGE_SIZE, total)} of {total} {noun}
      </span>
      <span className="slpc-inline">
        <button type="button" className="slpc-btn slpc-btn-soft" disabled={safe <= 1} onClick={() => onPage(safe - 1)}>
          Previous
        </button>
        <button type="button" className="slpc-btn slpc-btn-soft" disabled={safe >= pages} onClick={() => onPage(safe + 1)}>
          Next
        </button>
      </span>
    </div>
  )
}

function Waiting({ phase, children }) {
  return (
    <p className="slpc-empty">
      {children} <span className="slpc-pill">Coming in {phase}</span>
    </p>
  )
}

function Kpi({ label, icon, alert, children, foot }) {
  return (
    <div className="slpl-kpi">
      <div className="slpl-kpi-top">
        <span className="slpl-label">{label}</span>
        <span className={`slpl-kpi-icon ${alert ? 'is-alert' : ''}`}>{renderIcon(icon, 18)}</span>
      </div>
      <div className="slpl-kpi-value">{children}</div>
      <div className="slpl-kpi-foot">{foot}</div>
    </div>
  )
}

// What one assignment row means for one student (the report answers with counts of 0 or 1 when filtered).
function submissionTrail(row) {
  const mark = row.averageMark !== null && row.maxMarks !== null ? `${num(row.averageMark)} / ${num(row.maxMarks)}${row.averagePct !== null ? ` (${trimNumber(row.averagePct)}%)` : ''}` : null
  if (row.graded > 0 || row.returned > 0) return { tone: 'primary', title: `${row.title}: graded`, detail: mark ? `Awarded ${mark}` : 'Marked by the lecturer', stamp: row.returned > 0 ? 'Returned for revision' : '' }
  if (row.late > 0) return { tone: 'risk', title: `${row.title}: submitted late`, detail: 'Waiting to be graded', stamp: 'Late' }
  if (row.submitted > 0) return { tone: 'primary', title: `${row.title}: submitted`, detail: 'Waiting to be graded', stamp: 'On time' }
  if (row.missing > 0) return { tone: 'risk', title: `${row.title}: missing`, detail: 'The deadline has passed and nothing was handed in', stamp: 'Missing' }
  return { tone: 'none', title: `${row.title}: not submitted yet`, detail: 'The deadline has not passed', stamp: '' }
}

function StudentDrawer({ courseId, course, student, onClose }) {
  const closeRef = useRef(null)
  const suffix = `?student_id=${encodeURIComponent(student.id)}`
  const attendanceOne = useQuery({ queryKey: [...attendanceKey(courseId), student.id], queryFn: () => api(`/courses/${courseId}/reports/attendance${suffix}`), retry: false })
  const submissionsOne = useQuery({ queryKey: [...submissionsKey(courseId), student.id], queryFn: () => api(`/courses/${courseId}/reports/submissions${suffix}`), retry: false })
  const performanceOne = useQuery({ queryKey: [...performanceKey(courseId), student.id], queryFn: () => api(`/courses/${courseId}/reports/performance${suffix}`), retry: false })

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (event) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const sessionRows = pickList(attendanceOne.data, ['sessions']).map(readSession)
  const assignmentRows = pickList(submissionsOne.data, ['assignments']).map((raw, index) => readAssignment(raw, index, 1))
  const assessmentRows = pickList(performanceOne.data, ['assessments']).map((raw, index) => ({ ...readAssessment(raw, index), maxRaw: raw?.max_marks }))

  const stamp = (day) => (day ? day.iso : '')
  const trail = []
  sessionRows.forEach((session) => {
    const status = session.present > 0 ? 'Present' : session.late > 0 ? 'Late' : session.absent > 0 ? 'Absent' : session.excused > 0 ? 'Excused' : 'Not marked'
    trail.push({ key: `s-${session.key}`, sort: stamp(session.date), tone: session.absent > 0 ? 'risk' : session.present > 0 || session.late > 0 ? 'tertiary' : 'none', title: `Attendance: ${status}${session.topic ? ` • ${session.topic}` : ''}`, detail: 'Lecture session', stamp: fullDay(session.date) })
  })
  const assignmentTrail = assignmentRows.map((row, index) => ({ key: `a-${row.key}-${index}`, sort: stamp(row.due), ...submissionTrail(row), stamp: [fullDay(row.due), submissionTrail(row).stamp].filter((part) => part && part !== '—').join(' • ') }))
  trail.push(...assignmentTrail)
  trail.sort((a, b) => b.sort.localeCompare(a.sort))
  const marksTrail = assessmentRows.map((row) => {
    const has = row.entered !== null && row.entered > 0 && row.mean !== null
    const percent = has && row.maxMarks > 0 ? (row.mean / row.maxMarks) * 100 : null
    return {
      key: `m-${row.key}`,
      tone: has ? 'primary' : 'none',
      title: `${row.name}${row.type ? ` (${sentenceCase(row.type)})` : ''}`,
      detail: has ? `Mark ${num(row.mean)} / ${num(row.maxMarks)}${percent !== null ? ` (${trimNumber(percent)}%)` : ''}` : 'No mark entered yet',
      stamp: [row.weight !== null ? `Weight ${trimNumber(row.weight)}%` : '', row.published === true ? 'Published' : row.published === false ? 'Not published' : ''].filter(Boolean).join(' • '),
    }
  })

  const received = assignmentRows.reduce((sum, row) => sum + row.received, 0)
  const waiting = assignmentRows.reduce((sum, row) => sum + row.submitted + row.late, 0)
  const loading = attendanceOne.isPending || submissionsOne.isPending || performanceOne.isPending
  const failed = [attendanceOne, submissionsOne, performanceOne].some((query) => query.isError && !isNotReady(query.error))
  const attendance = student.attendance
  const performance = student.performance

  return (
    <div className="slpl-drawer">
      <button type="button" className="slpl-backdrop" aria-label="Close student inspector" onClick={onClose} tabIndex={-1} />
      <div className="slpl-panel-drawer" role="dialog" aria-modal="true" aria-label={`Student inspector: ${student.name || 'Student'}`}>
        <div className="slpl-drawer-head">
          <div className="slpl-drawer-who">
            <span className="slpl-badge-icon">{renderIcon('badge', 22)}</span>
            <span style={{ minWidth: 0 }}>
              <span className="slpl-drawer-name">{student.name || 'Student'}</span>
              {student.reg && <span className="slpl-mono slpl-strong">{student.reg}</span>}
            </span>
          </div>
          <button type="button" ref={closeRef} className="slpl-close" aria-label="Close" onClick={onClose}>
            {renderIcon('close', 20)}
          </button>
        </div>

        <div className="slpl-standing">
          <span>
            <span className="slpl-label">Standing in this course</span>
            <strong>{student.standing.label}</strong>
            <small>{student.standing.reason}</small>
          </span>
          <span className="slpl-tag is-ok">{course?.course_code ?? 'Course'} enrolled</span>
        </div>

        <div className="slpl-snap" aria-label="Snapshot">
          <div>
            <small>Attendance</small>
            <b>{attendance && attendance.pct !== null ? pctText(attendance.pct) : '—'}</b>
            <small>{attendance && attendance.counted > 0 ? `${attendance.attended}/${attendance.counted} sessions` : 'No sessions counted'}</small>
          </div>
          <div>
            <small>Current mark</small>
            <b className="is-ink">{performance && performance.pct !== null ? pctText(performance.pct) : '—'}</b>
            <small>{performance && performance.pct !== null ? `${num(performance.total)} of ${num(performance.covered)} marked` : 'No marks yet'}</small>
          </div>
          <div>
            <small>Submissions</small>
            <b>{submissionsOne.isSuccess ? `${received} / ${assignmentRows.length}` : '—'}</b>
            <small>{submissionsOne.isSuccess ? `${waiting} awaiting grade` : 'Loading'}</small>
          </div>
        </div>

        <div>
          <h3 className="slpl-trail-h">
            {renderIcon('history', 18)}
            Course interaction trail
          </h3>
          {loading && <Skeleton height={120} label="Loading this student's records" />}
          {!loading && failed && (
            <div className="slpc-alert" role="alert">
              Some of this student&apos;s records could not be loaded.
            </div>
          )}
          {!loading && trail.length + marksTrail.length === 0 && !failed && <p className="slpc-empty">Nothing has been recorded for this student yet.</p>}
          {!loading && trail.length + marksTrail.length > 0 && (
            <ul className="slpl-line" aria-label="Trail">
              {[...trail, ...marksTrail].map((item) => (
                <li key={item.key} className={item.tone && item.tone !== 'none' ? `is-${item.tone}` : ''}>
                  <b>{item.title}</b>
                  <span>{item.detail}</span>
                  {item.stamp && <em>{item.stamp}</em>}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="slpl-drawer-foot">
          <div className="slpl-drawer-actions">
            <Link to={`/lecturer/courses/${courseId}/attendance`}>
              {renderIcon('edit_calendar', 16)}
              Edit Attendance
            </Link>
            <Link to={`/lecturer/courses/${courseId}/marks`}>
              {renderIcon('edit_note', 16)}
              Edit Marks
            </Link>
            <Link to="/lecturer/assignments" className="is-primary">
              {renderIcon('rule', 16)}
              Grade Submissions
            </Link>
          </div>
          <p>Changes are made on those pages, then come back here and press Refresh.</p>
        </div>
      </div>
    </div>
  )
}

/* ---------- page ---------- */

export default function LecturerReports() {
  useCourseFonts()
  const { courseId: routeCourseId } = useParams()
  const [pickedCourse, setPickedCourse] = useState(routeCourseId || '')
  const [cycle, setCycle] = useState('all')
  const [typeFilter, setTypeFilter] = useState('all')
  const [tab, setTab] = useState('attendance')
  const [search, setSearch] = useState('')
  const [flagLow, setFlagLow] = useState(false)
  const [page, setPage] = useState(1)
  const [inspectedId, setInspectedId] = useState('')
  const [now, setNow] = useState(() => Date.now())
  const openerRef = useRef(null)

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])

  const coursesQuery = useQuery({ queryKey: COURSES_KEY, queryFn: fetchCourses })
  const courses = toList(coursesQuery.data)
  const course = courses.find((entry) => entry.id === pickedCourse) ?? courses[0]
  const courseId = course?.id
  const cycles = [...new Set(courses.map(cycleOf))]
  const courseChoices = courses.filter((entry) => cycle === 'all' || cycleOf(entry) === cycle || entry.id === courseId)

  const detailQuery = useQuery({ queryKey: courseKey(courseId), queryFn: () => api(`/courses/${courseId}`), enabled: Boolean(courseId) })
  const attendanceQuery = useQuery({ queryKey: attendanceKey(courseId), queryFn: () => api(`/courses/${courseId}/reports/attendance`), enabled: Boolean(courseId), retry: false })
  const performanceQuery = useQuery({ queryKey: performanceKey(courseId), queryFn: () => api(`/courses/${courseId}/reports/performance`), enabled: Boolean(courseId), retry: false })
  const submissionsQuery = useQuery({ queryKey: submissionsKey(courseId), queryFn: () => api(`/courses/${courseId}/reports/submissions`), enabled: Boolean(courseId), retry: false })

  const info = { ...course, ...(detailQuery.data ?? {}) }
  const enrolled = typeof detailQuery.data?.enrolled_count === 'number' ? detailQuery.data.enrolled_count : null

  const reports = [attendanceQuery, performanceQuery, submissionsQuery]
  const allNotReady = reports.every((query) => query.isError && isNotReady(query.error))
  const attReady = attendanceQuery.isSuccess
  const perfReady = performanceQuery.isSuccess
  const subReady = submissionsQuery.isSuccess
  const attMissing = attendanceQuery.isError && isNotReady(attendanceQuery.error)
  const perfMissing = performanceQuery.isError && isNotReady(performanceQuery.error)
  const subMissing = submissionsQuery.isError && isNotReady(submissionsQuery.error)
  const dataReady = attReady || perfReady
  const refreshing = reports.some((query) => query.isFetching) || detailQuery.isFetching
  const syncedAt = Math.max(0, ...reports.map((query) => (query.isSuccess ? query.dataUpdatedAt : 0)))

  // ----- normalise -----
  const attendanceStudents = pickList(attendanceQuery.data, ['students', 'per_student', 'items']).map(readAttendance).filter(Boolean)
  const performanceStudents = pickList(performanceQuery.data, ['students', 'per_student', 'items']).map(readPerformance).filter(Boolean)
  const sessions = pickList(attendanceQuery.data?.sessions ? attendanceQuery.data : { sessions: attendanceQuery.data?.per_session }, ['sessions']).map(readSession)
  const assessments = pickList(performanceQuery.data?.assessments ? performanceQuery.data : { assessments: performanceQuery.data?.per_assessment }, ['assessments']).map(readAssessment)
  const assignments = pickList(submissionsQuery.data, ['assignments', 'per_assignment', 'items']).map((raw, index) => readAssignment(raw, index, enrolled))

  const byId = new Map()
  attendanceStudents.forEach((entry) => byId.set(entry.id, { id: entry.id, name: entry.name, reg: entry.reg, attendance: entry, performance: null }))
  performanceStudents.forEach((entry) => {
    const known = byId.get(entry.id)
    if (known) {
      known.performance = entry
      known.name = known.name || entry.name
      known.reg = known.reg || entry.reg
    } else {
      byId.set(entry.id, { id: entry.id, name: entry.name, reg: entry.reg, attendance: null, performance: entry })
    }
  })
  const students = [...byId.values()].map((student) => ({ ...student, standing: standingOf(student) }))

  // ----- KPIs -----
  const withAttendance = attendanceStudents.filter((student) => student.counted > 0)
  const attendedTotal = withAttendance.reduce((sum, student) => sum + student.attended, 0)
  const countedTotal = withAttendance.reduce((sum, student) => sum + student.counted, 0)
  const cohortAttendance = attReady && countedTotal > 0 ? (attendedTotal / countedTotal) * 100 : null
  const lowAttendance = withAttendance.filter((student) => student.pct !== null && student.pct < ATTENDANCE_MIN).length

  const receivedTotal = assignments.reduce((sum, entry) => sum + entry.received, 0)
  const expectedTotal = assignments.reduce((sum, entry) => sum + entry.expected, 0)
  const lateTotal = assignments.reduce((sum, entry) => sum + entry.late, 0)
  const missingTotal = assignments.reduce((sum, entry) => sum + entry.missing, 0)
  const gradedTotal = assignments.reduce((sum, entry) => sum + entry.graded + entry.returned, 0)
  const ungradedTotal = assignments.reduce((sum, entry) => sum + entry.submitted + entry.late, 0)
  const submissionRate = subReady && expectedTotal > 0 ? (receivedTotal / expectedTotal) * 100 : null

  const percents = performanceStudents.map((student) => student.pct).filter((value) => value !== null)
  const mean = perfReady && percents.length > 0 ? percents.reduce((sum, value) => sum + value, 0) / percents.length : null
  const sortedPercents = [...percents].sort((a, b) => a - b)
  const median = sortedPercents.length === 0 ? null : sortedPercents.length % 2 ? sortedPercents[(sortedPercents.length - 1) / 2] : (sortedPercents[sortedPercents.length / 2 - 1] + sortedPercents[sortedPercents.length / 2]) / 2

  // ----- filters -----
  const needle = search.trim().toLowerCase()
  const visible = students.filter((student) => (!needle || `${student.name} ${student.reg}`.toLowerCase().includes(needle)) && (!flagLow || belowAttendance(student)))
  const attendanceRows = visible.filter((student) => student.attendance).sort(byPercentDesc((student) => student.attendance.pct))
  const ledgerRows = visible.filter((student) => student.performance).sort(byPercentDesc((student) => student.performance.pct))
  const types = [...new Set(assessments.map((entry) => entry.type).filter(Boolean))]
  const typedAssessments = assessments.filter((entry) => typeFilter === 'all' || entry.type === typeFilter)
  const filtersOn = Boolean(needle) || flagLow || typeFilter !== 'all'
  const inspected = students.find((student) => student.id === inspectedId)

  const goTab = (id) => {
    setTab(id)
    setPage(1)
  }
  const pickCourse = (id) => {
    setPickedCourse(id)
    setInspectedId('')
    setSearch('')
    setFlagLow(false)
    setTypeFilter('all')
    setPage(1)
  }
  const pickCycle = (value) => {
    setCycle(value)
    const matching = courses.filter((entry) => value === 'all' || cycleOf(entry) === value)
    if (matching.length > 0 && !matching.some((entry) => entry.id === courseId)) pickCourse(matching[0].id)
  }
  const openStudent = (event, id) => {
    openerRef.current = event.currentTarget
    setInspectedId(id)
  }
  const closeStudent = () => {
    setInspectedId('')
    setTimeout(() => openerRef.current?.focus(), 0)
  }
  const refresh = () => {
    reports.forEach((query) => query.refetch())
    detailQuery.refetch()
    setNow(Date.now())
  }

  // ----- exports -----
  const code = course?.course_code ?? 'course'
  const exportAttendance = () => downloadText(`attendance-${code}.csv`, toCsv(['Student', 'Registration no.', 'Present', 'Late', 'Excused', 'Absent', 'Attended', 'Counted', 'Attendance %', 'Eligibility'], attendanceRows.map((s) => [s.name, s.reg, s.attendance.present ?? '', s.attendance.late ?? '', s.attendance.excused ?? '', s.attendance.absent ?? '', s.attendance.attended ?? '', s.attendance.counted ?? '', s.attendance.pct === null ? '' : trimNumber(s.attendance.pct), eligibilityOf(s.attendance).label])), 'text/csv')
  const exportSubmissions = () => downloadText(`submissions-${code}.csv`, toCsv(['Assignment', 'Due', 'Max marks', 'Expected', 'Received', 'Late', 'Graded', 'Missing', 'Rate %', 'Average %'], assignments.map((e) => [e.title, e.due?.iso ?? '', e.maxMarks ?? '', e.expected, e.received, e.late, e.graded, e.missing, e.pct === null ? '' : trimNumber(e.pct), e.averagePct === null ? '' : trimNumber(e.averagePct)])), 'text/csv')
  const exportAssessments = () => downloadText(`assessments-${code}.csv`, toCsv(['Assessment', 'Type', 'Max marks', 'Weight %', 'Marks entered', 'Mean', 'Lowest', 'Highest'], typedAssessments.map((e) => [e.name, e.type, e.maxMarks ?? '', e.weight ?? '', e.entered ?? '', e.mean ?? '', e.min ?? '', e.max ?? ''])), 'text/csv')
  const exportLedger = () => downloadText(`ledger-${code}.csv`, toCsv(['Student', 'Registration no.', 'Marks entered', 'Weighted total', 'Weight marked', 'Weighted result %', 'Publish status'], ledgerRows.map((s) => [s.name, s.reg, s.performance.entered ?? '', s.performance.total ?? '', s.performance.covered ?? '', s.performance.pct === null ? '' : trimNumber(s.performance.pct), publishOf(s.performance).label])), 'text/csv')
  const exportCurrent = { attendance: exportAttendance, submissions: exportSubmissions, marks: exportLedger }[tab]
  const exportReady = (tab === 'attendance' && attReady && attendanceRows.length > 0) || (tab === 'submissions' && subReady && assignments.length > 0) || (tab === 'marks' && perfReady && ledgerRows.length > 0)

  const failedReports = [
    { query: attendanceQuery, name: 'attendance' },
    { query: performanceQuery, name: 'performance' },
    { query: submissionsQuery, name: 'submissions' },
  ].filter((entry) => entry.query.isError && !isNotReady(entry.query.error))

  const pageSlice = (rows) => rows.slice((Math.min(page, Math.max(1, Math.ceil(rows.length / PAGE_SIZE))) - 1) * PAGE_SIZE, Math.min(page, Math.max(1, Math.ceil(rows.length / PAGE_SIZE))) * PAGE_SIZE)

  return (
    <div className="slpc" aria-label="Course academic report and performance ledger">
      <style>{COURSE_STYLES}</style>
      <style>{REPORT_STYLES}</style>

      <div className="slpc-stack slpc-gap-lg">
        <div className="slpl-head">
          <div className="slpl-title-block">
            <nav className="slpc-trail" aria-label="Breadcrumb">
              <Link to="/lecturer" className="slpc-trail-link">
                Lecturer Dashboard
              </Link>
              <span className="slpc-trail-sep">{renderIcon('chevron_right', 14)}</span>
              <Link to="/lecturer/reports" className="slpc-trail-link">
                Academic Reports
              </Link>
              {course && (
                <>
                  <span className="slpc-trail-sep">{renderIcon('chevron_right', 14)}</span>
                  <span className="slpc-trail-current">
                    {course.course_code}: {course.course_name}
                  </span>
                </>
              )}
            </nav>
            <h1 className="slpl-title">Course Academic Report &amp; Performance Ledger</h1>
            {course && (
              <div className="slpl-badges">
                <span className="slpl-badge is-code">{course.course_code}</span>
                {info.status && (
                  <span className={`slpl-badge ${info.status === 'active' ? 'is-ok' : ''}`}>
                    <i aria-hidden="true" />
                    {info.status === 'active' ? 'Active course' : sentenceCase(info.status)}
                  </span>
                )}
                {info.credit_hours ? <span className="slpl-badge">{info.credit_hours} Credit Hours</span> : null}
                {(info.academic_year || info.semester) && <span className="slpl-badge">{cycleOf(info)}</span>}
              </div>
            )}
          </div>
          {course && (
            <div className="slpl-actions slpl-noprint">
              <span className="slpl-sync">
                {renderIcon('cloud_done', 16)}
                <span>
                  Data: <strong>{syncedAt > 0 ? `Synced ${agoText(syncedAt, now)}` : refreshing ? 'Syncing…' : 'Not synced yet'}</strong>
                </span>
              </span>
              <Link to="/lecturer/reports" className="slpl-pill">
                {renderIcon('apps', 18)}
                <span>All units</span>
              </Link>
              <button type="button" className={`slpl-pill ${refreshing ? 'slpl-spin' : ''}`} onClick={refresh} disabled={refreshing}>
                {renderIcon('refresh', 18)}
                <span>{refreshing ? 'Refreshing' : 'Refresh'}</span>
              </button>
              <button type="button" className="slpl-pill" onClick={exportCurrent} disabled={!exportReady}>
                {renderIcon('table_view', 18)}
                <span>Export CSV</span>
              </button>
              <button type="button" className="slpl-pill is-primary" onClick={() => window.print()} title="Opens the print dialog. Choose Save as PDF.">
                {renderIcon('picture_as_pdf', 18)}
                <span>PDF Report</span>
              </button>
            </div>
          )}
        </div>

        {coursesQuery.isPending && <Skeleton height={160} label="Loading your courses" />}
        {coursesQuery.isError && <ErrorCard message="Your courses could not be loaded." onRetry={() => coursesQuery.refetch()} />}
        {coursesQuery.isSuccess && courses.length === 0 && <p className="slpc-empty">You are not assigned to any course yet, so there are no reports to show.</p>}

        {course && (
          <>
            <section className="slpc-card slpl-filters slpl-noprint" aria-label="Report scope and filters">
              <div className="slpl-grid">
                <div className="slpl-field is-c4">
                  <label className="slpl-label" htmlFor="slpl-course">
                    Active course scope
                  </label>
                  <div className="slpl-select">
                    <span className="is-lead">{renderIcon('folder_supervised', 20)}</span>
                    <select id="slpl-course" value={courseId} onChange={(event) => pickCourse(event.target.value)}>
                      {courseChoices.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.course_code}: {entry.course_name}
                        </option>
                      ))}
                    </select>
                    <span className="is-trail">{renderIcon('expand_more', 20)}</span>
                  </div>
                </div>
                <div className="slpl-field is-c3">
                  <label className="slpl-label" htmlFor="slpl-cycle">
                    Academic cycle
                  </label>
                  <div className="slpl-select">
                    <span className="is-lead">{renderIcon('event_note', 20)}</span>
                    <select id="slpl-cycle" value={cycle} onChange={(event) => pickCycle(event.target.value)}>
                      <option value="all">All cycles</option>
                      {cycles.map((entry) => (
                        <option key={entry} value={entry}>
                          {entry}
                        </option>
                      ))}
                    </select>
                    <span className="is-trail">{renderIcon('expand_more', 20)}</span>
                  </div>
                </div>
                <div className="slpl-field is-c2">
                  <label className="slpl-label" htmlFor="slpl-type">
                    Assessment type
                  </label>
                  <div className="slpl-select is-plain">
                    <select id="slpl-type" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
                      <option value="all">All Types</option>
                      {types.map((entry) => (
                        <option key={entry} value={entry}>
                          {sentenceCase(entry)}
                        </option>
                      ))}
                    </select>
                    <span className="is-trail">{renderIcon('unfold_more', 20)}</span>
                  </div>
                </div>
                <div className="slpl-field is-c3">
                  <label className="slpl-toggle">
                    <span>
                      {renderIcon('warning', 20)}
                      Flag Attendance &lt; {ATTENDANCE_MIN}%
                    </span>
                    <input
                      type="checkbox"
                      checked={flagLow}
                      onChange={(event) => {
                        setFlagLow(event.target.checked)
                        setPage(1)
                      }}
                    />
                  </label>
                </div>
              </div>
              <div className="slpl-find">
                <label className="slpl-search">
                  {renderIcon('search', 20)}
                  <input
                    type="search"
                    value={search}
                    onChange={(event) => {
                      setSearch(event.target.value)
                      setPage(1)
                    }}
                    placeholder="Search student by name or reg # ..."
                    aria-label="Search students"
                  />
                </label>
                <div className="slpl-count">
                  <code aria-label="Students shown">{dataReady ? `${visible.length} / ${students.length}` : '— / —'}</code>
                  <span>Students in the course ledger</span>
                  {filtersOn && (
                    <button
                      type="button"
                      className="slpc-btn slpc-btn-soft"
                      onClick={() => {
                        setSearch('')
                        setFlagLow(false)
                        setTypeFilter('all')
                        setPage(1)
                      }}
                    >
                      Clear filters
                    </button>
                  )}
                </div>
              </div>
            </section>

            {allNotReady && (
              <PhasePanel icon="analytics" title="Reports are not switched on yet" phase="Phase 8">
                Attendance, submission and performance reports for this course will appear here as soon as the reporting service goes live. Nothing is shown until the server can answer, so no figure here is ever a guess.
              </PhasePanel>
            )}

            {failedReports.length > 0 && (
              <div className="slpc-alert" role="alert">
                The {failedReports.map((entry) => entry.name).join(', ')} {failedReports.length === 1 ? 'report' : 'reports'} could not be loaded, so the figures that depend on {failedReports.length === 1 ? 'it are' : 'them are'} hidden.
                <button type="button" className="slpc-btn slpc-btn-soft" style={{ marginLeft: 8 }} onClick={() => failedReports.forEach((entry) => entry.query.refetch())}>
                  Try again
                </button>
              </div>
            )}

            {!allNotReady && (
              <>
                <section className="slpl-kpis" aria-label="Report summary">
                  <Kpi label="Total cohort" icon="group" foot={<><i aria-hidden="true" />{dataReady ? `${students.length} in the report` : '—'}</>}>
                    <strong aria-label="Total cohort">{enrolled ?? (dataReady ? students.length : '—')}</strong>
                    <span className="is-primary">Active</span>
                  </Kpi>
                  <Kpi label="Avg attendance" icon="co_present" foot={attReady ? `${sessions.length} ${sessions.length === 1 ? 'lecture' : 'lectures'} held to date` : attMissing ? 'Not switched on yet' : '—'}>
                    <strong aria-label="Cohort attendance">{pctText(cohortAttendance)}</strong>
                    {attReady && lowAttendance > 0 && (
                      <span className="is-risk">
                        {lowAttendance} &lt; {ATTENDANCE_MIN}% limit
                      </span>
                    )}
                  </Kpi>
                  <Kpi label="Submissions" icon="assignment_turned_in" foot={subReady ? `${pctText(submissionRate)} rate (${assignments.length} ${assignments.length === 1 ? 'assignment' : 'assignments'})` : subMissing ? 'Not switched on yet' : '—'}>
                    <strong aria-label="Submissions received">{subReady ? receivedTotal : '—'}</strong>
                    {subReady && <span>/ {expectedTotal}</span>}
                  </Kpi>
                  <Kpi label="Grading backlog" icon="pending_actions" alert foot={subReady ? <b>{`${gradedTotal} graded • ${lateTotal} late • ${missingTotal} missing`}</b> : '—'}>
                    <strong className="is-primary" aria-label="Grading backlog">{subReady ? ungradedTotal : '—'}</strong>
                    <span>Ungraded</span>
                  </Kpi>
                  <Kpi label="Class mark mean" icon="analytics" foot={perfReady ? (median !== null ? `Class median ${trimNumber(median)}%` : 'No marks entered yet') : perfMissing ? 'Not switched on yet' : '—'}>
                    <strong aria-label="Weighted assessment mean">{pctText(mean)}</strong>
                    {mean !== null && <span>of weight marked</span>}
                  </Kpi>
                </section>

                <div>
                  <div className="slpl-tabs slpl-noprint" role="group" aria-label="Report views">
                    {TABS.map((entry) => (
                      <button key={entry.id} type="button" className={`slpl-tab ${tab === entry.id ? 'is-active' : ''}`} aria-pressed={tab === entry.id} onClick={() => goTab(entry.id)}>
                        {renderIcon(entry.icon, 18)}
                        <span>{entry.short}</span>
                        <code>{entry.code}</code>
                      </button>
                    ))}
                  </div>

                  <div className="slpl-canvas">
                    {tab === 'attendance' && (
                      <section className="slpl-panel" aria-label="Attendance summary">
                        <div className="slpl-panel-head">
                          <div>
                            <h2 className="slpl-h">Cohort Attendance Audit Log</h2>
                            <p className="slpl-sub">
                              {attReady ? `Continuous roll validation across ${sessions.length} ${sessions.length === 1 ? 'lecture session' : 'lecture sessions'}${cycleOf(info) !== 'No term set' ? ` (${cycleOf(info)})` : ''}. ` : ''}Minimum attendance: {ATTENDANCE_MIN}%. Excused sessions are not counted.
                            </p>
                          </div>
                          <span className="slpl-sorted">
                            Sorted by:<b>Attendance % (Descending)</b>
                          </span>
                        </div>
                        {attMissing && <Waiting phase="Phase 8">The attendance report is not switched on yet.</Waiting>}
                        {attendanceQuery.isPending && <Skeleton height={140} label="Loading attendance" />}
                        {attReady && students.length === 0 && <p className="slpc-empty">No attendance has been recorded yet.</p>}
                        {attReady && students.length > 0 && attendanceRows.length === 0 && <p className="slpc-empty">No students match these filters.</p>}
                        {attendanceRows.length > 0 && (
                          <>
                            <Table
                              label="Attendance by student"
                              rowKey={(row) => row.id}
                              rows={pageSlice(attendanceRows)}
                              columns={[
                                { key: 'student', label: 'Student identity', render: (row) => <Person student={row} /> },
                                { key: 'reg', label: 'Reg. number', render: (row) => <span className="slpl-mono">{row.reg || '—'}</span> },
                                { key: 'attended', label: `Attended${sessions.length ? ` (${sessions.length})` : ''}`, align: 'center', render: (row) => <span className="slpl-strong">{num(row.attendance.attended)}</span> },
                                { key: 'missed', label: 'Missed', align: 'center', render: (row) => num(row.attendance.absent) },
                                { key: 'late', label: 'Late', align: 'center', render: (row) => num(row.attendance.late) },
                                { key: 'excused', label: 'Excused', align: 'center', render: (row) => num(row.attendance.excused) },
                                {
                                  key: 'pct',
                                  label: 'Calculated %',
                                  align: 'center',
                                  render: (row) => <span className={`slpl-pct ${row.attendance.pct !== null && row.attendance.pct < ATTENDANCE_MIN ? 'is-low' : row.attendance.pct !== null ? 'is-high' : ''}`}>{row.attendance.pct === null ? '—' : `${row.attendance.pct.toFixed(1)}%`}</span>,
                                },
                                { key: 'status', label: 'Eligibility status', render: (row) => <span className={`slpl-tag is-${eligibilityOf(row.attendance).tone}`}>{eligibilityOf(row.attendance).label}</span> },
                                {
                                  key: 'action',
                                  label: 'Action',
                                  align: 'end',
                                  render: (row) => (
                                    <button type="button" className="slpl-inspect" aria-label={`Inspect ${row.name || 'student'}`} onClick={(event) => openStudent(event, row.id)}>
                                      Inspect
                                      {renderIcon('visibility', 16)}
                                    </button>
                                  ),
                                },
                              ]}
                            />
                            <Pager total={attendanceRows.length} page={page} onPage={setPage} noun="students" />
                          </>
                        )}
                        {attReady && sessions.length > 0 && (
                          <ul className="slpl-tools" aria-label="Sessions" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                            {[...sessions].sort((a, b) => (a.date?.iso ?? '').localeCompare(b.date?.iso ?? '')).map((session) => (
                              <li key={session.key} className={`slpl-tag ${session.pct !== null && session.pct < ATTENDANCE_MIN ? 'is-risk' : 'is-ok'}`} title={session.topic || undefined}>
                                {fullDay(session.date)} • {session.counted > 0 ? `${session.attended}/${session.counted} (${trimNumber(session.pct)}%)` : 'Not marked'}
                              </li>
                            ))}
                          </ul>
                        )}
                      </section>
                    )}

                    {tab === 'submissions' && (
                      <section className="slpl-panel" aria-label="Assignment submissions">
                        <div className="slpl-panel-head">
                          <div>
                            <h2 className="slpl-h">Assignment &amp; Deliverables Registry</h2>
                            <p className="slpl-sub">Received counts students who handed something in. Missing counts students who handed nothing in after the deadline.</p>
                          </div>
                        </div>
                        {subMissing && <Waiting phase="Phase 8">The submissions report is not switched on yet.</Waiting>}
                        {submissionsQuery.isPending && <Skeleton height={120} label="Loading submissions" />}
                        {subReady && assignments.length === 0 && <p className="slpc-empty">No assignments have been published for this course yet.</p>}
                        {subReady && assignments.length > 0 && (
                          <Table
                            label="Assignment submissions"
                            rowKey={(row) => row.key}
                            rows={assignments}
                            columns={[
                              { key: 'title', label: 'Assessment artifact', render: (row) => <span className="slpl-who"><span className="slpl-name">{row.title}</span>{row.maxMarks !== null && <span className="slpl-reg">Out of {num(row.maxMarks)}</span>}</span> },
                              { key: 'due', label: 'Deadline', render: (row) => <span className="slpl-mono">{fullDay(row.due)}</span> },
                              { key: 'received', label: 'Received', align: 'center', render: (row) => <span className="slpl-strong">{row.received}/{row.expected}</span> },
                              { key: 'late', label: 'Late', align: 'center', render: (row) => row.late },
                              { key: 'graded', label: 'Graded', align: 'center', render: (row) => row.graded + row.returned },
                              { key: 'missing', label: 'Missing', align: 'center', render: (row) => <span className={row.missing > 0 ? 'slpl-bad' : ''}>{row.missing}</span> },
                              { key: 'average', label: 'Average score', align: 'center', render: (row) => pctText(row.averagePct) },
                              { key: 'rate', label: 'Submission rate', align: 'end', render: (row) => <span className={`slpl-pct ${row.pct !== null && row.pct < ATTENDANCE_MIN ? 'is-low' : ''}`}>{pctText(row.pct)}</span> },
                            ]}
                          />
                        )}
                      </section>
                    )}

                    {tab === 'marks' && (
                      <>
                        <section className="slpl-panel" aria-label="Assessment results">
                          <div className="slpl-panel-head">
                            <div>
                              <h2 className="slpl-h">Assessment &amp; Marks Ledger</h2>
                              <p className="slpl-sub">Per-assessment statistics. Draft grades stay hidden from students until they are published.{typeFilter !== 'all' ? ` Showing ${sentenceCase(typeFilter)} assessments only; student results below always cover every assessment.` : ''}</p>
                            </div>
                            <button type="button" className="slpl-pill slpl-noprint" onClick={exportAssessments} disabled={!perfReady || typedAssessments.length === 0}>
                              {renderIcon('table_view', 18)}
                              <span>Export assessments</span>
                            </button>
                          </div>
                          {perfMissing && <Waiting phase="Phase 8">The performance report is not switched on yet.</Waiting>}
                          {performanceQuery.isPending && <Skeleton height={120} label="Loading assessments" />}
                          {perfReady && assessments.length === 0 && <p className="slpc-empty">No assessment components have been set up yet.</p>}
                          {perfReady && assessments.length > 0 && typedAssessments.length === 0 && <p className="slpc-empty">No assessment of this type.</p>}
                          {perfReady && typedAssessments.length > 0 && (
                            <Table
                              label="Assessment results"
                              rowKey={(row) => row.key}
                              rows={typedAssessments}
                              columns={[
                                { key: 'name', label: 'Assessment', render: (row) => <span className="slpl-who"><span className="slpl-name">{row.name}</span>{row.type ? <span className="slpl-reg">{sentenceCase(row.type)}</span> : null}</span> },
                                { key: 'weight', label: 'Weight', align: 'center', render: (row) => (row.weight === null ? '—' : `${trimNumber(row.weight)}%`) },
                                { key: 'max', label: 'Out of', align: 'center', render: (row) => num(row.maxMarks) },
                                { key: 'entered', label: 'Marks entered', align: 'center', render: (row) => num(row.entered) },
                                { key: 'mean', label: 'Mean', align: 'center', render: (row) => <span className="slpl-strong">{num(row.mean)}</span> },
                                { key: 'min', label: 'Lowest', align: 'center', render: (row) => num(row.min) },
                                { key: 'highest', label: 'Highest', align: 'center', render: (row) => num(row.max) },
                                { key: 'published', label: 'Publish status', align: 'end', render: (row) => <span className={`slpl-tag ${row.published === true ? 'is-ok' : row.published === false ? 'is-warn' : 'is-none'}`}>{row.published === true ? 'Published' : row.published === false ? 'Draft (hidden)' : '—'}</span> },
                              ]}
                            />
                          )}
                        </section>

                        <section className="slpl-panel" aria-label="Student ledger">
                          <div className="slpl-panel-head">
                            <div>
                              <h2 className="slpl-h">Academic Performance Ledger</h2>
                              <p className="slpl-sub">Weighted result = weighted total as a percentage of the weight marked so far. Students under {PASS_PERCENT}% are flagged.</p>
                            </div>
                          </div>
                          {performanceQuery.isPending && <Skeleton height={120} label="Loading the ledger" />}
                          {perfReady && performanceStudents.length === 0 && <p className="slpc-empty">No student records yet.</p>}
                          {perfReady && performanceStudents.length > 0 && ledgerRows.length === 0 && <p className="slpc-empty">No students match these filters.</p>}
                          {ledgerRows.length > 0 && (
                            <>
                              <Table
                                label="Student ledger"
                                rowKey={(row) => row.id}
                                rows={pageSlice(ledgerRows)}
                                columns={[
                                  { key: 'student', label: 'Student', render: (row) => <Person student={row} /> },
                                  { key: 'reg', label: 'Reg. number', render: (row) => <span className="slpl-mono">{row.reg || '—'}</span> },
                                  { key: 'entered', label: 'Marks entered', align: 'center', render: (row) => num(row.performance.entered) },
                                  { key: 'weighted', label: 'Weighted score', align: 'center', render: (row) => (row.performance.pct === null ? '—' : <span className="slpl-strong">{num(row.performance.total)} / {num(row.performance.covered)}</span>) },
                                  { key: 'pct', label: 'Result', align: 'center', render: (row) => <span className={`slpl-pct ${row.performance.pct !== null && row.performance.pct < PASS_PERCENT ? 'is-low' : row.performance.pct !== null ? 'is-high' : ''}`}>{pctText(row.performance.pct === null ? null : Math.round(row.performance.pct * 10) / 10)}</span> },
                                  { key: 'publish', label: 'Publish status', render: (row) => <span className={`slpl-tag is-${publishOf(row.performance).tone}`}>{publishOf(row.performance).label}</span> },
                                  {
                                    key: 'action',
                                    label: 'Action',
                                    align: 'end',
                                    render: (row) => (
                                      <button type="button" className="slpl-inspect" aria-label={`Inspect ${row.name || 'student'}`} onClick={(event) => openStudent(event, row.id)}>
                                        Inspect
                                        {renderIcon('visibility', 16)}
                                      </button>
                                    ),
                                  },
                                ]}
                              />
                              <Pager total={ledgerRows.length} page={page} onPage={setPage} noun="students" />
                            </>
                          )}
                        </section>
                      </>
                    )}
                  </div>
                </div>

                <section className="slpl-footer" aria-label="Access note">
                  <div className="slpl-footer-main">
                    <span className="slpl-footer-icon">{renderIcon('verified_user', 18)}</span>
                    <span style={{ minWidth: 0 }}>
                      <strong>Role-based access: lecturer only</strong>
                      <code>GET /courses/{'{course_id}'}/reports/{'{attendance,submissions,performance}'}</code>
                    </span>
                  </div>
                  <p>Only the courses you are assigned to appear here, and only their enrolled students.</p>
                </section>
              </>
            )}
          </>
        )}
      </div>

      {inspected && <StudentDrawer key={inspected.id} courseId={courseId} course={info} student={inspected} onClose={closeStudent} />}
    </div>
  )
}
