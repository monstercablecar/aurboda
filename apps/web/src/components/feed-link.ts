export function feedLink(content: string) {
  const template = document.createElement('template')
  template.innerHTML = content
  for (const a of template.content.querySelectorAll('a[href]')) {
    if (a.closest('blockquote,.mention,.hashtag,[rel~="tag"]')) continue
    const url = URL.parse(a.getAttribute('href') ?? '')
    if (
      url?.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      url.href.length <= 2000
    ) {
      return url.href
    }
  }
  return null
}
