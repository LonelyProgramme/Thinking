import { openDB, type IDBPDatabase } from 'idb'
import type { DiagramDoc, DocMeta } from '../types'

const DB_NAME = 'thinking-flow-db'
const STORE = 'docs'
const VERSION = 1

let dbPromise: Promise<IDBPDatabase> | null = null

function getDB(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'id' })
        }
      },
    })
  }
  return dbPromise
}

export async function listDocs(): Promise<DocMeta[]> {
  const db = await getDB()
  const all = (await db.getAll(STORE)) as DiagramDoc[]
  return all
    .map(({ id, title, type, createdAt, updatedAt, trashedAt }) => ({
      id,
      title,
      type,
      createdAt,
      updatedAt,
      trashedAt,
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function getDoc(id: string): Promise<DiagramDoc | undefined> {
  const db = await getDB()
  return (await db.get(STORE, id)) as DiagramDoc | undefined
}

export async function putDoc(doc: DiagramDoc): Promise<void> {
  const db = await getDB()
  await db.put(STORE, doc)
}

export async function removeDoc(id: string): Promise<void> {
  const db = await getDB()
  await db.delete(STORE, id)
}
