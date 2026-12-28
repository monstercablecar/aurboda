import DOMPurify from 'dompurify'

// The fork's timeline uses formatted rows and zone bars. Keep only their static layout.
export const setTooltip = (target: HTMLElement, markup: string) => {
  const fragment = DOMPurify.sanitize(markup, {
    ALLOWED_ATTR: ['class', 'style'],
    ALLOWED_TAGS: ['div', 'span', 'strong', 'br'],
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    RETURN_DOM_FRAGMENT: true,
  })
  for (const node of fragment.querySelectorAll<HTMLElement>('[style]')) {
    const original = node.style
    const safe = document.createElement('span').style
    for (const property of [
      'color',
      'background-color',
      'width',
      'height',
      'margin-right',
      'padding-left',
      'font-size',
      'border-radius',
      'opacity',
    ]) {
      const value = original.getPropertyValue(property)
      if (/^(?:#[\da-f]+|rgba?\([\d., %]+\)|[\d.]+(?:%|px)?)$/i.test(value)) safe.setProperty(property, value)
    }
    if (original.display === 'inline-block') safe.display = 'inline-block'
    node.style.cssText = safe.cssText
  }
  target.replaceChildren(fragment)
}
