<script setup lang="ts">
import { RouterLink, RouterView, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useBudgetStore } from '@/stores/budget'

const auth = useAuthStore()
const budget = useBudgetStore()
const router = useRouter()

async function signOut() {
  await auth.signOut()
  router.push({ name: 'login' })
}
</script>

<template>
  <header v-if="auth.user" class="topbar">
    <div class="inner">
      <RouterLink to="/" class="brand">Bill Tracker</RouterLink>
      <nav>
        <RouterLink to="/">Pay periods</RouterLink>
        <RouterLink to="/bills">Bills</RouterLink>
        <RouterLink to="/settings">Settings</RouterLink>
      </nav>
      <button class="btn small" @click="signOut">Sign out</button>
    </div>
  </header>
  <main class="page">
    <div v-if="budget.error" class="error-banner">{{ budget.error }}</div>
    <RouterView />
  </main>
</template>

<style scoped>
.topbar {
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  position: sticky;
  top: 0;
  z-index: 10;
}
.inner {
  max-width: 880px;
  margin: 0 auto;
  padding: 10px 16px;
  display: flex;
  align-items: center;
  gap: 20px;
}
.brand {
  font-weight: 700;
  color: var(--text);
  text-decoration: none;
}
nav {
  display: flex;
  gap: 4px;
  flex: 1;
}
nav a {
  padding: 6px 10px;
  border-radius: 6px;
  color: var(--muted);
  text-decoration: none;
  font-weight: 500;
}
nav a.router-link-exact-active {
  color: var(--text);
  background: var(--surface-2);
}
.page {
  max-width: 880px;
  margin: 0 auto;
  padding: 24px 16px 64px;
}
@media (max-width: 560px) {
  .brand {
    display: none;
  }
  .inner {
    gap: 8px;
  }
}
</style>
