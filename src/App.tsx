import { useState } from 'react'
import { EditorPage } from './components/EditorPage'
import { HomePage } from './components/HomePage'

type View = { page: 'home' } | { page: 'editor'; id: string }

export default function App() {
  const [view, setView] = useState<View>({ page: 'home' })

  if (view.page === 'home') {
    return <HomePage onOpen={(id) => setView({ page: 'editor', id })} />
  }
  return (
    <EditorPage
      docId={view.id}
      onBack={() => setView({ page: 'home' })}
      onOpen={(id) => setView({ page: 'editor', id })}
    />
  )
}
