// @vitest-environment jsdom
import { Suspense } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen } from '@testing-library/react'
import { lazyPage } from './lazyPage'

afterEach(cleanup)

const Hello = ({ name }: { name: string }) => <p>Hello {name}</p>
const view = (Page: ReturnType<typeof lazyPage<{ name: string }>>) => render(<Suspense fallback={<p>Loading</p>}><Page name="Ada"/></Suspense>)

it('renders straight away, with no fallback, once its code has been fetched ahead', async () => {
  const load = vi.fn(async () => Hello)
  const Page = lazyPage(load)
  await Page.preload()
  view(Page)
  expect(screen.getByText('Hello Ada')).toBeInTheDocument()
  expect(screen.queryByText('Loading')).toBeNull()
  expect(load).toHaveBeenCalledTimes(1)
})

it('shows the fallback while its code loads, then the page', async () => {
  let arrive: (component: typeof Hello) => void = () => {}
  const Page = lazyPage(() => new Promise<typeof Hello>(resolve => { arrive = resolve }))
  view(Page)
  expect(screen.getByText('Loading')).toBeInTheDocument()
  await act(async () => { arrive(Hello) })
  expect(await screen.findByText('Hello Ada')).toBeInTheDocument()
})

it('tries again after a fetch that failed', async () => {
  const load = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(Hello)
  const Page = lazyPage<{ name: string }>(load)
  await expect(Page.preload()).rejects.toThrow('offline')
  await Page.preload()
  view(Page)
  expect(screen.getByText('Hello Ada')).toBeInTheDocument()
})
