<script setup lang="ts">
import { watch } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const router = useRouter()

watch(
  () => auth.user,
  (u) => {
    if (u) router.replace({ name: 'dashboard' })
  },
)
</script>

<template>
  <div class="login card">
    <h1>Bill Tracker</h1>
    <p class="muted">See what every paycheck has to cover before it lands.</p>
    <button class="btn primary" @click="auth.signIn">Sign in with Google</button>
    <p v-if="auth.error" class="error-banner">{{ auth.error }}</p>
  </div>
</template>

<style scoped>
.login {
  max-width: 380px;
  margin: 12vh auto 0;
  padding: 32px;
  text-align: center;
  display: flex;
  flex-direction: column;
  gap: 12px;
  align-items: center;
}
.error-banner {
  margin: 8px 0 0;
}
</style>
