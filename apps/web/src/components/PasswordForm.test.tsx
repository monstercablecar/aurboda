// @vitest-environment jsdom
import { render } from 'preact'
import { act } from 'preact/test-utils'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { resetQuerySession } from '../state/queryClient'
import { PasswordForm } from './PasswordForm'
import { SessionBoundary } from './SessionBoundary'

const api = vi.hoisted(() => ({ reset: vi.fn(), change: vi.fn() }))
vi.mock('../state/api/account-password', () => ({
  resetAdminUserPassword: api.reset,
  changeMyPassword: api.change,
}))

let root: HTMLDivElement
beforeEach(() => {
  root = document.createElement('div')
  document.body.append(root)
  api.reset.mockReset().mockResolvedValue(undefined)
  api.change.mockReset().mockResolvedValue(undefined)
})
afterEach(() => {
  act(() => render(null, root))
  root.remove()
})

const input = (id: string, value: string) => {
  const field = root.querySelector<HTMLInputElement>(`#${id}`)
  if (!field) throw new Error(`Missing ${id}`)
  act(() => {
    field.value = value
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const submit = async () => {
  await act(async () => {
    root.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await Promise.resolve()
  })
}
const button = () => root.querySelector('button')

test('admin must confirm the selected username and matching passwords', async () => {
  act(() => render(<PasswordForm username="bobby" admin />, root))
  input('admin-reset-new', 'synthetic starter password')
  input('admin-reset-repeat', 'different password')
  input('admin-reset-username', 'alice')
  expect(button()?.disabled).toBe(true)
  await submit()
  expect(api.reset).not.toHaveBeenCalled()
  input('admin-reset-repeat', 'synthetic starter password')
  input('admin-reset-username', 'bobby')
  expect(button()?.disabled).toBe(false)
  await submit()
  expect(api.reset).toHaveBeenCalledWith('bobby', {
    confirm_username: 'bobby',
    new_password: 'synthetic starter password',
  })
  expect([...root.querySelectorAll('input')].every((field) => field.value === '')).toBe(true)
  expect(root.textContent).toContain('Password reset for bobby.')
  expect(root.textContent).toContain('must choose their own password')
})

test('self-change sends the exact current and new password, then clears all credentials', async () => {
  act(() => render(<PasswordForm username="bobby" />, root))
  input('account-password-current', 'starter password')
  input('account-password-new', ' new lösenord ✓ ')
  input('account-password-repeat', ' new lösenord ✓ ')
  await submit()
  expect(api.change).toHaveBeenCalledWith({
    current_password: 'starter password',
    new_password: ' new lösenord ✓ ',
  })
  expect(root.textContent).toContain('Password changed.')
  expect([...root.querySelectorAll('input')].every((field) => field.value === '')).toBe(true)
})

test('failed requests clear fields and do not render or log credential-bearing errors', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  api.change.mockRejectedValue(new Error('SECRET synthetic request body'))
  try {
    act(() => render(<PasswordForm username="bobby" />, root))
    input('account-password-current', 'old secret')
    input('account-password-new', 'new secret')
    input('account-password-repeat', 'new secret')
    await submit()
    expect(root.querySelector('[role="alert"]')).not.toBeNull()
    expect(root.textContent).not.toContain('SECRET')
    expect(log).not.toHaveBeenCalled()
    expect([...root.querySelectorAll('input')].every((field) => field.value === '')).toBe(true)
  } finally {
    log.mockRestore()
  }
})

test('switching admin targets clears the draft and ignores the old request completion', async () => {
  let resolve: (() => void) | undefined
  api.reset.mockReturnValue(
    new Promise<void>((done) => {
      resolve = done
    }),
  )
  act(() => render(<PasswordForm key="bobby" username="bobby" admin />, root))
  input('admin-reset-username', 'bobby')
  input('admin-reset-new', 'starter')
  input('admin-reset-repeat', 'starter')
  await submit()
  act(() => render(<PasswordForm key="carol" username="carol" admin />, root))
  await act(async () => {
    resolve?.()
    await Promise.resolve()
  })
  expect(root.textContent).toContain('carol')
  expect(root.textContent).not.toContain('Password reset for bobby')
  expect([...root.querySelectorAll('input')].every((field) => field.value === '')).toBe(true)
})

test('session transition clears password drafts through the existing boundary', () => {
  act(() =>
    render(
      <SessionBoundary>
        <PasswordForm username="bobby" />
      </SessionBoundary>,
      root,
    ),
  )
  input('account-password-current', 'unfinished private password')
  act(() => resetQuerySession())
  expect(root.querySelector<HTMLInputElement>('#account-password-current')?.value).toBe('')
})
