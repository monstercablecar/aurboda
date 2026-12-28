// @vitest-environment jsdom
import { expect, test } from 'vitest'

import { setTooltip } from './safeTooltip'

test('retains formatted text and color without active markup or network styles', () => {
  const tip = document.createElement('div')
  setTooltip(
    tip,
    '<div onclick="alert(1)" style="color:red;background:url(https://example.org);position:fixed"><strong>Run</strong><img src=x><script>bad()</script></div>',
  )
  expect(tip.querySelector('strong')?.textContent).toBe('Run')
  expect(tip.querySelector('img,script,[onclick]')).toBeNull()
  expect(tip.innerHTML).not.toMatch(/url\(|fixed/)
  setTooltip(tip, '<span style="color:#ff0000">Next</span>')
  expect(tip.querySelector('span')?.style.color).toBe('rgb(255, 0, 0)')
  expect(tip.textContent).toBe('Next')
})
