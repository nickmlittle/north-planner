import { lazy, useState, type ComponentType } from 'react'

/**
 * A page whose code loads on its own, like `lazy`, with one difference: once the code is there it renders straight
 * away. `lazy` always shows the fallback the first time, and React then holds a shown fallback for 300ms, so a page
 * fetched ahead still opened on a blank. `preload` fetches the code without showing anything.
 */
export function lazyPage<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  let Loaded: ComponentType<Props> | undefined
  let loading: Promise<ComponentType<Props>> | undefined
  // A failed fetch is forgotten, so the next try starts again.
  const preload = () => loading ??= load().then(component => Loaded = component, error => { loading = undefined; throw error })
  const Waiting = lazy(() => preload().then(component => ({ default: component })))
  function Page(props: Props) {
    // Chosen once for each time the page opens, so code arriving later doesn't swap the component under an open page.
    const [Component] = useState<ComponentType<Props>>(() => Loaded ?? (Waiting as unknown as ComponentType<Props>))
    return <Component {...props}/>
  }
  return Object.assign(Page, { preload })
}
