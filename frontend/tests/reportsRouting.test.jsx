import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { vi } from 'vitest'

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn() }))
vi.mock('../src/services/apiClient.js', () => ({ api: apiMock }))

const auth = { user: { id: 'u1', full_name: 'Demo Lecturer', role: 'lecturer', details: {} }, loading: false, logout: vi.fn() }
vi.mock('../src/app/AuthContext.jsx', () => ({ useAuth: () => auth }))
vi.mock('../src/pages/lecturer/LecturerReportsHub.jsx', () => ({ default: () => <p>hub page</p> }))
vi.mock('../src/pages/lecturer/LecturerReports.jsx', () => ({ default: () => <p>unit report page</p> }))
vi.mock('../src/pages/lecturer/LecturerDashboard.jsx', () => ({ default: () => <p>dashboard page</p> }))

import AppRoutes from '../src/app/routes.jsx'

function visit(path) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  apiMock.mockReset()
  apiMock.mockResolvedValue({ items: [], total: 0 })
})

test.each([
  ['/lecturer/reports', 'hub page'],
  ['/lecturer/reports/c1', 'unit report page'],
  ['/lecturer/courses/c1/reports', 'unit report page'],
])('%s shows the right reports page', async (path, text) => {
  visit(path)
  expect(await screen.findByText(text)).toBeInTheDocument()
  expect(screen.queryByText(/Delivered in Phase/)).not.toBeInTheDocument()
})
