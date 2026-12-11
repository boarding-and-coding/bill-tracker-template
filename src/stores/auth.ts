import { defineStore } from 'pinia'
import { ref } from 'vue'
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut as fbSignOut,
  type User,
} from 'firebase/auth'
import { auth } from '@/firebase'

export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>(null)
  const error = ref<string | null>(null)

  /** Resolves once Firebase has restored (or not) the previous session. */
  const ready = new Promise<void>((resolve) => {
    onAuthStateChanged(auth, (u) => {
      user.value = u
      resolve()
    })
  })

  async function signIn() {
    error.value = null
    try {
      await signInWithPopup(auth, new GoogleAuthProvider())
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e)
    }
  }

  async function signOut() {
    await fbSignOut(auth)
  }

  return { user, error, ready, signIn, signOut }
})
