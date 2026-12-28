// @vitest-environment jsdom
import { test, expect } from 'vitest'

import { feedLink } from './feed-link'
test('uses the full destination behind shortened Mastodon text and skips tags and mentions', () => {
  expect(
    feedLink(
      '<a rel="tag" href="https://example.org/tag">#food</a><a class="mention" href="https://example.org/user">@user</a><a href="https://recipes.example/long"><span class="ellipsis">recipes</span></a>',
    ),
  ).toEqual('https://recipes.example/long')
})
test('excludes credentials, custom ports and quoted links', () => {
  expect(
    feedLink(
      '<a href="https://user@example.org">private</a><blockquote><a href="https://example.org">quoted</a></blockquote><a href="https://example.org:8443">port</a>',
    ),
  ).toBeNull()
})
