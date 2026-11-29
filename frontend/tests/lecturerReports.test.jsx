import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { vi } from 'vitest'

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn() }))
vi.mock('../src/services/apiClient.js', () => ({ api: apiMock }))

import LecturerReports from '../src/pages/lecturer/LecturerReports.jsx'

configure({ asyncUtilTimeout: 5000 })
vi.setConfig({ testTimeout: 15000 })

const COURSES = {
  items: [
    { id: 'c1', course_code: 'CS401', course_name: 'Adv. Software Engineering', academic_year: '2025/2026', semester: 'Semester 2' },
    { id: 'c2', course_code: 'CS402', course_name: 'Cloud Architecture', academic_year: '2025/2026', semester: 'Semester 2' },
    { id: 'c3', course_code: 'CS300', course_name: 'Databases', academic_year: '2024/2025', semester: 'Semester 1' },
  ],
  total: 3,
}
const DETAIL = {
  c1: { id: 'c1', course_code: 'CS401', course_name: 'Adv. Software Engineering', enrolled_count: 4, credit_hours: 4, status: 'active', academic_year: '2025/2026', semester: 'Semester 2' },
  c2: { id: 'c2', course_code: 'CS402', course_name: 'Cloud Architecture', enrolled_count: 0, status: 'active' },
  c3: { id: 'c3', course_code: 'CS300', course_name: 'Databases', enrolled_count: 0, status: 'archived' },
}

const att = (id, name, reg, present, late, absent, excused = 0) => ({ student_id: id, full_name: name, registration_number: reg, present, late, absent, excused, attended: present + late, counted_sessions: present + late + absent })
const perf = (id, name, reg, total, graded, published, entered) => ({ student_id: id, full_name: name, registration_number: reg, marks_entered: entered, weighted_total: total, weight_graded: graded, weight_published: published, weighted_percent: (total / graded) * 100 })

// attended / counted: 4/4, 3/4, 2/4, 3/4 -> 12/16 = 75%; only Marcus is under 75%
const ATTENDANCE = {
  students: [att('s1', 'Elena Rostova', 'REG-0842', 4, 0, 0), att('s2', 'Tariq Al-Mansoor', 'REG-0914', 3, 0, 1), att('s3', 'Marcus Vance', 'REG-0621', 2, 0, 2, 1), att('s4', 'Chloe Bennett', 'REG-0775', 2, 1, 1)],
  sessions: [
    { session_id: 'a', session_date: '2026-02-13', topic: 'gRPC', present: 3, late: 0, absent: 1, excused: 0 },
    { session_id: 'b', session_date: '2026-02-06', topic: 'Containers', present: 4, late: 0, absent: 0, excused: 0 },
  ],
}
// weighted results on 50 marked weight: 90%, 70%, 40%, 60% -> mean 65%, median 65%
const PERFORMANCE = {
  students: [perf('s1', 'Elena Rostova', 'REG-0842', 45, 50, 50, 2), perf('s2', 'Tariq Al-Mansoor', 'REG-0914', 35, 50, 25, 2), perf('s3', 'Marcus Vance', 'REG-0621', 20, 50, 0, 2), perf('s4', 'Chloe Bennett', 'REG-0775', 30, 50, 50, 2)],
  assessments: [
    { assessment_id: 'x1', name: 'Midterm', type: 'exam', max_marks: 50, weight: 50, published: true, marks_entered: 4, average: 31.5, lowest: 20, highest: 45 },
    { assessment_id: 'x2', name: 'Lab 1', type: 'practical', max_marks: 20, weight: 10, published: false, marks_entered: 3, average: 15, lowest: 9, highest: 19 },
  ],
}
// 3/4 and 4/4 received -> 7/8; ungraded = submitted + late = 2; graded 5
const SUBMISSIONS = {
  assignments: [
    { assignment_id: 'g1', title: 'Design Doc', due_at: '2026-02-20T10:00:00Z', max_marks: 20, enrolled: 4, total_submissions: 3, submitted: 1, late: 1, graded: 1, returned: 0, not_submitted: 1, missing: 1, average_percent: 72.5 },
    { assignment_id: 'g2', title: 'Lab 2', due_at: '2026-03-01T10:00:00Z', max_marks: 10, enrolled: 4, total_submissions: 4, submitted: 0, late: 0, graded: 4, returned: 0, not_submitted: 0, missing: 0, average_percent: 80 },
  ],
}
// what the three reports answer for Marcus (s3) alone
const ONE = {
  attendance: { sessions: [{ session_id: 'a', session_date: '2026-02-13', topic: 'gRPC', present: 0, late: 0, absent: 1, excused: 0 }, { session_id: 'b', session_date: '2026-02-06', topic: 'Containers', present: 1, late: 0, absent: 0, excused: 0 }], students: [] },
  submissions: { assignments: [{ assignment_id: 'g1', title: 'Design Doc', due_at: '2026-02-20T10:00:00Z', max_marks: 20, enrolled: 1, total_submissions: 0, submitted: 0, late: 0, graded: 0, returned: 0, not_submitted: 1, missing: 1 }, { assignment_id: 'g2', title: 'Lab 2', due_at: '2026-03-01T10:00:00Z', max_marks: 10, enrolled: 1, total_submissions: 1, submitted: 0, late: 0, graded: 1, returned: 0, not_submitted: 0, missing: 0, average_mark: 8, average_percent: 80 }] },
  performance: { students: [], assessments: [{ assessment_id: 'x1', name: 'Midterm', type: 'exam', max_marks: 50, weight: 50, published: true, marks_entered: 1, average: 20 }] },
}

const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { status })

function install(overrides = {}) {
  apiMock.mockImplementation(async (path) => {
    if (path in overrides) {
      const value = overrides[path]
      if (value instanceof Error) throw value
      return value
    }
    if (path === '/courses?page_size=100') return COURSES
    let m = path.match(/^\/courses\/(c\d)$/)
    if (m) return DETAIL[m[1]]
    m = path.match(/^\/courses\/(c\d)\/reports\/(attendance|performance|submissions)\?student_id=s3$/)
    if (m) return ONE[m[2]]
    m = path.match(/^\/courses\/(c\d)\/reports\/(attendance|performance|submissions)$/)
    if (m) {
      if (m[1] !== 'c1') return m[2] === 'submissions' ? { assignments: [] } : { students: [], sessions: [], assessments: [] }
      return { attendance: ATTENDANCE, performance: PERFORMANCE, submissions: SUBMISSIONS }[m[2]]
    }
    throw new Error(`unexpected request: ${path}`)
  })
}

function renderPage(path = '/lecturer/reports/c1') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/lecturer/reports" element={<LecturerReports />} />
          <Route path="/lecturer/reports/:courseId" element={<LecturerReports />} />
          <Route path="/lecturer/courses/:courseId/reports" element={<LecturerReports />} />
          <Route path="/lecturer/assignments" element={<p>assignments page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const kpis = () => within(screen.getByLabelText('Report summary'))
const tab = (name) => screen.getByRole('button', { name })
const table = (name) => screen.getByRole('table', { name })
const bodyRows = (name) => within(table(name)).getAllByRole('row').slice(1)
const names = (name) => bodyRows(name).map((row) => row.textContent)
const loaded = async () => waitFor(() => expect(kpis().getByLabelText('Cohort attendance')).toHaveTextContent('75%'))

beforeEach(() => {
  apiMock.mockReset()
})

test('works every KPI out from the report rows so totals reconcile', async () => {
  install()
  renderPage()
  await loaded()
  expect(screen.getByRole('heading', { level: 1, name: 'Course Academic Report & Performance Ledger' })).toBeInTheDocument()
  expect(kpis().getByLabelText('Total cohort')).toHaveTextContent('4')
  expect(kpis().getByText('2 lectures held to date')).toBeInTheDocument()
  expect(kpis().getByText('1 < 75% limit')).toBeInTheDocument()
  expect(kpis().getByLabelText('Submissions received')).toHaveTextContent('7')
  expect(kpis().getByText('/ 8')).toBeInTheDocument()
  expect(kpis().getByText('87.5% rate (2 assignments)')).toBeInTheDocument()
  expect(kpis().getByLabelText('Grading backlog')).toHaveTextContent('2')
  expect(kpis().getByText('5 graded • 1 late • 1 missing')).toBeInTheDocument()
  expect(kpis().getByLabelText('Weighted assessment mean')).toHaveTextContent('65%')
  expect(kpis().getByText('Class median 65%')).toBeInTheDocument()
  expect(screen.getByText('Active course')).toBeInTheDocument()
  expect(screen.getByText('4 Credit Hours')).toBeInTheDocument()
  expect(screen.getAllByText('2025/2026 • Semester 2').length).toBeGreaterThan(0)
  expect(screen.getByText(/Synced just now/)).toBeInTheDocument()
})

test('attendance tab lists students highest attendance first with an eligibility status', async () => {
  install()
  renderPage()
  await loaded()
  const rows = names('Attendance by student')
  expect(rows).toHaveLength(4)
  expect(rows[0]).toContain('Elena Rostova')
  expect(rows[3]).toContain('Marcus Vance')
  const elena = bodyRows('Attendance by student')[0]
  expect(elena).toHaveTextContent('100.0%')
  expect(elena).toHaveTextContent('Perfect')
  const marcus = bodyRows('Attendance by student')[3]
  expect(marcus).toHaveTextContent('50.0%')
  expect(marcus).toHaveTextContent('Below 75%')
  expect(marcus).toHaveTextContent('REG-0621')
  const tariq = bodyRows('Attendance by student').find((row) => row.textContent.includes('Tariq'))
  expect(tariq).toHaveTextContent('75.0%')
  expect(tariq).toHaveTextContent('Good standing')
  const sessions = within(screen.getByLabelText('Sessions')).getAllByRole('listitem')
  expect(sessions[0]).toHaveTextContent('6 Feb 2026 • 4/4 (100%)')
  expect(sessions[1]).toHaveTextContent('13 Feb 2026 • 3/4 (75%)')
})

test('searches students and flags those under the attendance limit', async () => {
  install()
  renderPage()
  await loaded()
  expect(screen.getByLabelText('Students shown')).toHaveTextContent('4 / 4')
  fireEvent.change(screen.getByLabelText('Search students'), { target: { value: 'reg-0914' } })
  expect(names('Attendance by student')).toHaveLength(1)
  expect(names('Attendance by student')[0]).toContain('Tariq')
  expect(screen.getByLabelText('Students shown')).toHaveTextContent('1 / 4')
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
  fireEvent.click(screen.getByLabelText(/Flag Attendance/))
  expect(names('Attendance by student')).toHaveLength(1)
  expect(names('Attendance by student')[0]).toContain('Marcus')
  fireEvent.change(screen.getByLabelText('Search students'), { target: { value: 'nobody' } })
  expect(screen.getByText('No students match these filters.')).toBeInTheDocument()
})

test('submissions tab reconciles received, late, graded and missing per assignment', async () => {
  install()
  renderPage()
  await loaded()
  fireEvent.click(tab(/Assignment & Submissions/))
  const doc = within(table('Assignment submissions')).getByText('Design Doc').closest('tr')
  expect(doc).toHaveTextContent('3/4')
  expect(doc).toHaveTextContent('72.5%')
  expect(doc).toHaveTextContent('75%')
  expect(doc).toHaveTextContent('Out of 20')
  expect(doc).toHaveTextContent('20 Feb 2026')
  const lab = within(table('Assignment submissions')).getByText('Lab 2').closest('tr')
  expect(lab).toHaveTextContent('4/4')
  expect(lab).toHaveTextContent('100%')
})

test('marks tab shows per-assessment statistics, publish state and a type filter', async () => {
  install()
  renderPage()
  await loaded()
  fireEvent.click(tab(/Assessment & Marks Ledger/))
  const midterm = within(table('Assessment results')).getByText('Midterm').closest('tr')
  expect(midterm).toHaveTextContent('50%')
  expect(midterm).toHaveTextContent('31.5')
  expect(midterm).toHaveTextContent('Published')
  expect(within(table('Assessment results')).getByText('Lab 1').closest('tr')).toHaveTextContent('Draft (hidden)')
  fireEvent.change(screen.getByLabelText('Assessment type'), { target: { value: 'practical' } })
  expect(bodyRows('Assessment results')).toHaveLength(1)
  expect(names('Assessment results')[0]).toContain('Lab 1')
  expect(screen.getByText(/Showing Practical assessments only/)).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Assessment type'), { target: { value: 'all' } })
  expect(bodyRows('Assessment results')).toHaveLength(2)
})

test('the student ledger shows weighted scores, results and publish status', async () => {
  install()
  renderPage()
  await loaded()
  fireEvent.click(tab(/Assessment & Marks Ledger/))
  const rows = bodyRows('Student ledger')
  expect(rows[0]).toHaveTextContent('Elena Rostova')
  expect(rows[0]).toHaveTextContent('45 / 50')
  expect(rows[0]).toHaveTextContent('90%')
  expect(rows[0]).toHaveTextContent('Published')
  const tariq = rows.find((row) => row.textContent.includes('Tariq'))
  expect(tariq).toHaveTextContent('Partly published')
  const marcus = rows.find((row) => row.textContent.includes('Marcus'))
  expect(marcus).toHaveTextContent('20 / 50')
  expect(marcus).toHaveTextContent('40%')
  expect(marcus).toHaveTextContent('Draft (hidden)')
})

test('Inspect opens a drawer with that student’s own attendance, submissions and marks', async () => {
  install()
  renderPage()
  await loaded()
  const opener = screen.getByRole('button', { name: 'Inspect Marcus Vance' })
  fireEvent.click(opener)
  const drawer = await screen.findByRole('dialog', { name: 'Student inspector: Marcus Vance' })
  expect(apiMock).toHaveBeenCalledWith('/courses/c1/reports/attendance?student_id=s3')
  expect(apiMock).toHaveBeenCalledWith('/courses/c1/reports/submissions?student_id=s3')
  expect(apiMock).toHaveBeenCalledWith('/courses/c1/reports/performance?student_id=s3')
  const panel = within(drawer)
  expect(panel.getByText('Needs attention')).toBeInTheDocument()
  expect(panel.getByText(/Attendance is under 75% and marks are under 50%/)).toBeInTheDocument()
  const snapshot = within(panel.getByLabelText('Snapshot'))
  expect(snapshot.getByText('50%')).toBeInTheDocument()
  expect(snapshot.getByText('2/4 sessions')).toBeInTheDocument()
  expect(snapshot.getByText('40%')).toBeInTheDocument()
  await waitFor(() => expect(snapshot.getByText('1 / 2')).toBeInTheDocument())
  const trail = await panel.findByLabelText('Trail')
  const items = within(trail).getAllByRole('listitem').map((item) => item.textContent)
  expect(items.some((text) => text.includes('Attendance: Absent') && text.includes('gRPC'))).toBe(true)
  expect(items.some((text) => text.includes('Attendance: Present') && text.includes('Containers'))).toBe(true)
  expect(items.some((text) => text.includes('Design Doc: missing'))).toBe(true)
  expect(items.some((text) => text.includes('Lab 2: graded') && text.includes('Awarded 8 / 10 (80%)'))).toBe(true)
  expect(items.some((text) => text.includes('Midterm (Exam)') && text.includes('Mark 20 / 50 (40%)'))).toBe(true)
  expect(panel.getByRole('link', { name: 'Edit Attendance' })).toHaveAttribute('href', '/lecturer/courses/c1/attendance')
  expect(panel.getByRole('link', { name: 'Edit Marks' })).toHaveAttribute('href', '/lecturer/courses/c1/marks')
  expect(panel.getByRole('link', { name: 'Grade Submissions' })).toHaveAttribute('href', '/lecturer/assignments')
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await waitFor(() => expect(opener).toHaveFocus())
})

test('the drawer closes from the close button and the backdrop', async () => {
  install()
  renderPage()
  await loaded()
  fireEvent.click(screen.getByRole('button', { name: 'Inspect Elena Rostova' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Inspect Elena Rostova' }))
  await screen.findByRole('dialog')
  fireEvent.click(screen.getByRole('button', { name: 'Close student inspector' }))
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

describe('export', () => {
  const readBlob = (blob) =>
    new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.readAsText(blob)
    })

  async function exportWith(buttonName) {
    const blobs = []
    const files = []
    URL.createObjectURL = vi.fn((blob) => {
      blobs.push(blob)
      return 'blob:x'
    })
    URL.revokeObjectURL = vi.fn()
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
      files.push(this.download)
    })
    fireEvent.click(screen.getByRole('button', { name: buttonName }))
    await waitFor(() => expect(blobs).toHaveLength(1))
    click.mockRestore()
    return { file: files[0], text: await readBlob(blobs[0]) }
  }

  test('Export CSV downloads the tab you are looking at', async () => {
    install()
    renderPage()
    await loaded()
    let out = await exportWith(/Export CSV/)
    expect(out.file).toBe('attendance-CS401.csv')
    expect(out.text.split('\n')[0]).toBe('Student,Registration no.,Present,Late,Excused,Absent,Attended,Counted,Attendance %,Eligibility')
    expect(out.text.split('\n')[1]).toBe('Elena Rostova,REG-0842,4,0,0,0,4,4,100,Perfect')
    fireEvent.click(tab(/Assignment & Submissions/))
    out = await exportWith(/Export CSV/)
    expect(out.file).toBe('submissions-CS401.csv')
    expect(out.text).toContain('Design Doc,2026-02-20,20,4,3,1,1,1,75,72.5')
  })

  test('the ledger and assessments download, and formula cells are neutralised', async () => {
    const bad = { ...PERFORMANCE, assessments: [{ ...PERFORMANCE.assessments[0], name: '=HYPERLINK("x")' }] }
    install({ '/courses/c1/reports/performance': bad })
    renderPage()
    await loaded()
    fireEvent.click(tab(/Assessment & Marks Ledger/))
    let out = await exportWith(/Export assessments/)
    expect(out.file).toBe('assessments-CS401.csv')
    expect(out.text.split('\n')[0]).toBe('Assessment,Type,Max marks,Weight %,Marks entered,Mean,Lowest,Highest')
    expect(out.text).toContain(`"'=HYPERLINK(""x"")"`)
    out = await exportWith(/Export CSV/)
    expect(out.file).toBe('ledger-CS401.csv')
    expect(out.text.split('\n')[0]).toBe('Student,Registration no.,Marks entered,Weighted total,Weight marked,Weighted result %,Publish status')
    expect(out.text).toContain('Marcus Vance,REG-0621,2,20,50,40,Draft (hidden)')
  })
})

test('PDF Report opens the print dialog and Refresh asks the server again', async () => {
  install()
  const print = vi.spyOn(window, 'print').mockImplementation(() => {})
  renderPage()
  await loaded()
  fireEvent.click(screen.getByRole('button', { name: /PDF Report/ }))
  expect(print).toHaveBeenCalled()
  print.mockRestore()
  const before = apiMock.mock.calls.filter(([path]) => path === '/courses/c1/reports/attendance').length
  await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh' })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
  await waitFor(() => expect(apiMock.mock.calls.filter(([path]) => path === '/courses/c1/reports/attendance').length).toBe(before + 1))
})

test('breadcrumb and All units lead back to the all-units page', async () => {
  install()
  renderPage()
  await loaded()
  expect(screen.getByRole('link', { name: 'Academic Reports' })).toHaveAttribute('href', '/lecturer/reports')
  expect(screen.getByRole('link', { name: /All units/ })).toHaveAttribute('href', '/lecturer/reports')
  expect(screen.getByRole('link', { name: 'Lecturer Dashboard' })).toHaveAttribute('href', '/lecturer')
})

test('says reports are not switched on yet and shows no figures', async () => {
  install({
    '/courses/c1/reports/attendance': httpError(404),
    '/courses/c1/reports/performance': httpError(404),
    '/courses/c1/reports/submissions': httpError(501),
  })
  renderPage()
  await waitFor(() => expect(screen.getByText('Reports are not switched on yet')).toBeInTheDocument())
  expect(screen.getByText('Coming in Phase 8')).toBeInTheDocument()
  expect(screen.queryByLabelText('Report summary')).not.toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})

test('a failed report is flagged and retried while the rest still shows', async () => {
  let fail = true
  apiMock.mockImplementation(async (path) => {
    if (path === '/courses?page_size=100') return COURSES
    if (path === '/courses/c1') return DETAIL.c1
    if (path === '/courses/c1/reports/attendance') return ATTENDANCE
    if (path === '/courses/c1/reports/performance') return PERFORMANCE
    if (path === '/courses/c1/reports/submissions') {
      if (fail) throw httpError(500)
      return SUBMISSIONS
    }
    throw new Error(`unexpected request: ${path}`)
  })
  renderPage()
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('submissions report could not be loaded'))
  expect(kpis().getByLabelText('Submissions received')).toHaveTextContent('—')
  expect(kpis().getByLabelText('Cohort attendance')).toHaveTextContent('75%')
  fail = false
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(kpis().getByLabelText('Submissions received')).toHaveTextContent('7'))
})

test('a course with no records shows honest empty states', async () => {
  install()
  renderPage('/lecturer/courses/c2/reports')
  await waitFor(() => expect(screen.getByText('No attendance has been recorded yet.')).toBeInTheDocument())
  expect(kpis().getByLabelText('Cohort attendance')).toHaveTextContent('—')
  expect(screen.getByRole('button', { name: /Export CSV/ })).toBeDisabled()
  fireEvent.click(tab(/Assessment & Marks Ledger/))
  expect(screen.getByText('No assessment components have been set up yet.')).toBeInTheDocument()
  expect(screen.getByText('No student records yet.')).toBeInTheDocument()
})

test('the first course is shown without a course id, and the cycle filter narrows the course list', async () => {
  install()
  renderPage('/lecturer/reports')
  await loaded()
  const courseSelect = screen.getByLabelText('Active course scope')
  expect(courseSelect).toHaveValue('c1')
  expect(within(courseSelect).getAllByRole('option')).toHaveLength(3)
  fireEvent.change(screen.getByLabelText('Academic cycle'), { target: { value: '2024/2025 • Semester 1' } })
  await waitFor(() => expect(screen.getByLabelText('Active course scope')).toHaveValue('c3'))
  expect(within(screen.getByLabelText('Active course scope')).getAllByRole('option')).toHaveLength(1)
  fireEvent.change(screen.getByLabelText('Academic cycle'), { target: { value: 'all' } })
  fireEvent.change(screen.getByLabelText('Active course scope'), { target: { value: 'c1' } })
  await loaded()
  expect(apiMock).toHaveBeenCalledWith('/courses/c1/reports/attendance')
})

test('switching course loads that course and the route course is honoured', async () => {
  install()
  renderPage('/lecturer/courses/c2/reports')
  await waitFor(() => expect(screen.getByLabelText('Active course scope')).toHaveValue('c2'))
  fireEvent.change(screen.getByLabelText('Active course scope'), { target: { value: 'c1' } })
  await loaded()
  expect(names('Attendance by student')).toHaveLength(4)
})

test('shows a clear message when the courses cannot load or none are assigned', async () => {
  install({ '/courses?page_size=100': { items: [], total: 0 } })
  const view = renderPage()
  await waitFor(() => expect(screen.getByText(/not assigned to any course/)).toBeInTheDocument())
  view.unmount()
  install({ '/courses?page_size=100': httpError(500) })
  renderPage()
  await waitFor(() => expect(screen.getByText('Your courses could not be loaded.')).toBeInTheDocument())
})

test('long student lists are paged', async () => {
  const many = Array.from({ length: 12 }, (_, index) => att(`m${index}`, `Student ${String(index).padStart(2, '0')}`, `R-${index}`, 4, 0, 0))
  install({ '/courses/c1/reports/attendance': { students: many, sessions: [] } })
  renderPage()
  await waitFor(() => expect(bodyRows('Attendance by student')).toHaveLength(10))
  expect(screen.getByText('Showing 1–10 of 12 students')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(bodyRows('Attendance by student')).toHaveLength(2)
  expect(screen.getByText('Showing 11–12 of 12 students')).toBeInTheDocument()
})
