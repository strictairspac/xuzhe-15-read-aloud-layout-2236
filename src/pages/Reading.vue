<script setup lang="ts">
import { computed, ref } from 'vue'
import { useReadingPlayer } from '../composables/useReadingPlayer'
import { useWorkspace } from '../store'
import { meta, rowTime } from '../core/workspace'
import { normalizeCredential } from '../core/credential'
import { buildScript } from '../domain/script'
import { evaluate } from '../domain/analysis'
import { seedRecords } from '../domain/records'
import { scenarios } from '../domain/controls'
import SectionHead from '../components/SectionHead.vue'

const player = useReadingPlayer()
player.init()

const {
  session, cue, position, total, confirmedCount, remainingMs, remainingSeconds, cueProgress, sessionProgress,
  importError, blockedCredential, sameCredentialTitle, switchArmed, storageError,
} = player

const app = useWorkspace()
const fileInput = ref<HTMLInputElement | null>(null)
const dragOver = ref(false)

const runsById = computed(() => new Map(app.state.runs.map(run => [run.id, run])))
const localCredentialRows = computed(() =>
  app.state.handoffs
    .map(handoff => ({ handoff, run: runsById.value.get(handoff.runId) }))
    .filter((row): row is { handoff: typeof row.handoff; run: NonNullable<typeof row.run> } => Boolean(row.run)),
)

function triggerFile() {
  fileInput.value?.click()
}

async function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) await player.openFile(file)
  input.value = ''
}

async function onDrop(event: DragEvent) {
  dragOver.value = false
  const file = event.dataTransfer?.files?.[0]
  if (file) await player.openFile(file)
}

function onArmChange(event: Event) {
  player.armSwitch((event.target as HTMLInputElement).checked)
}

function loadDemo() {
  const parameters = { ...scenarios[1].values }
  const at = new Date().toISOString()
  const script = buildScript(seedRecords, parameters, '《小伞沿河走》· 入门点读', at)
  const result = evaluate(seedRecords, parameters)
  const credential = normalizeCredential({
    workspace: meta.title,
    run: { id: 'demo-xiaosan-ru-men', at, scenario: scenarios[1].name, parameters, inputs: seedRecords.map(item => item.name), result, script },
    handoff: { runId: 'demo-xiaosan-ru-men', at, note: '周六领读演示凭证：入门点读 22 行。' },
  }, 'xiaosan-yan-shi.json')
  if ('error' in credential) {
    importError.value = credential.error
    return
  }
  player.openCredential(credential)
}

function formatSeconds(value: number) {
  return value.toFixed(1)
}
</script>

<template>
  <main class="reading-page" data-testid="reading-page">
    <SectionHead title="周六领读" hint="活动室没有网络也能开场：打开编辑发来的交接凭证，按签发时的断句和留时领读；进度保存在这台平板上，中断后回到第一处未确认的提示。">
      <AppButton primary data-testid="open-credential" @click="triggerFile">打开交接凭证</AppButton>
    </SectionHead>

    <input
      ref="fileInput"
      class="file-input-sr"
      type="file"
      accept="application/json,.json"
      data-testid="credential-file"
      aria-label="打开编辑发来的交接凭证 JSON 文件"
      @change="onFileChange"
    />

    <p v-if="importError" class="feedback reading-alert" role="alert" data-testid="import-error">{{ importError }}</p>
    <p v-if="storageError" class="feedback reading-alert" role="alert" data-testid="storage-error">{{ storageError }}</p>

    <!-- 误开另一份凭证：只提示，不覆盖正在领读的进度 -->
    <section v-if="blockedCredential && session" class="guard-panel" data-testid="import-blocked" aria-live="assertive">
      <h2>没有覆盖正在领读的进度</h2>
      <p>
        当前《<strong>{{ session.title }}</strong>》正在领读，已到第 <strong>{{ position }}</strong> / {{ total }} 处提示（已确认 {{ confirmedCount }} 处）。
        刚选择的是《<strong>{{ blockedCredential.title }}</strong>》（{{ blockedCredential.fileName }}）。
      </p>
      <p class="guard-rule">误开另一份凭证或重试打开同一份，都不覆盖正在领读的进度。当前仍停在第 {{ position }} / {{ total }} 处提示；如需改用新凭证，请显式确认后再切换。</p>
      <label class="guard-check"><input type="checkbox" :checked="switchArmed" data-testid="switch-confirm" @change="onArmChange" />我确认放弃当前领读进度，改用这份新凭证</label>
      <div class="actions action-row">
        <AppButton primary data-testid="switch-credential" :disabled="!switchArmed" @click="player.switchToBlocked()">改用新凭证开始</AppButton>
        <AppButton secondary data-testid="dismiss-blocked" @click="player.dismissBlocked()">保留当前领读</AppButton>
      </div>
    </section>

    <!-- 重试打开同一份凭证：保持原进度 -->
    <section v-if="sameCredentialTitle" class="same-panel" role="status" data-testid="same-credential-notice">
      <p>这份《{{ sameCredentialTitle }}》就是当前正在领读的凭证，已保留第 {{ position }} / {{ total }} 处进度，不会重新开始。</p>
      <AppButton secondary data-testid="dismiss-same" @click="player.dismissSameNotice()">知道了，继续领读</AppButton>
    </section>

    <!-- 无会话：打开凭证 -->
    <section v-if="!session" class="reader-empty" data-testid="reader-empty">
      <div
        class="drop-zone"
        :class="{ dragging: dragOver }"
        data-testid="drop-zone"
        tabindex="0"
        role="button"
        aria-label="选择或拖入交接凭证文件"
        @dragover.prevent="dragOver = true"
        @dragleave.prevent="dragOver = false"
        @drop.prevent="onDrop"
        @click="triggerFile"
        @keydown.enter.prevent="triggerFile"
        @keydown.space.prevent="triggerFile"
      >
        <span class="drop-mark" aria-hidden="true">凭证</span>
        <h2>打开编辑发来的交接凭证</h2>
        <p>选择编辑签发的 JSON 交接凭证，页面会按签发时的断句逐行提示，并使用凭证里定下的留时。</p>
        <div class="actions"><AppButton primary data-testid="choose-file-empty" @click.stop="triggerFile">选择凭证文件</AppButton></div>
        <small>也可以把凭证文件直接拖到这里 · 全程离线运行</small>
      </div>

      <section v-if="localCredentialRows.length" class="panel local-credentials" data-testid="local-credentials">
        <h2>本机已签发凭证</h2>
        <p>这台浏览器上由复核员签发并保存的交接凭证，可直接打开领读。</p>
        <ul class="local-list">
          <li v-for="row in localCredentialRows" :key="row.handoff.runId">
            <button type="button" class="local-cred" data-testid="local-credential" @click="player.openRun(row.run, row.handoff)">
              <strong>{{ row.run.scenario }} · {{ row.run.script?.cues.length ?? row.run.result.findings.length }} 处提示</strong>
              <small>{{ rowTime(row.handoff.at) }} · {{ row.handoff.note }}</small>
            </button>
          </li>
        </ul>
      </section>

      <section class="panel demo-card">
        <h2>没有带凭证？</h2>
        <p>先载入《小伞沿河走》入门点读演示稿（22 行断句、含两组问答留时），熟悉领读台的节奏与恢复方式。</p>
        <AppButton secondary data-testid="load-demo-script" @click="loadDemo">载入演示领读稿</AppButton>
      </section>
    </section>

    <!-- 领读舞台 -->
    <section v-else-if="session.status === 'running' && cue" class="reading-stage panel" data-testid="reading-stage">
      <div class="stage-top">
        <div class="credential-id">
          <h2 class="credential-title" data-testid="credential-title">{{ session.title }}</h2>
          <p class="credential-meta">
            <span data-testid="credential-file-name">{{ session.fileName }}</span>
            <span aria-hidden="true">·</span>
            <span>签发于 {{ rowTime(session.issuedAt) }}</span>
            <StatusPill :tone="session.recoveryPending ? 'warn' : 'good'">{{ session.recoveryPending ? '中断恢复·待领读人确认' : '领读进行中' }}</StatusPill>
          </p>
          <p v-if="session.note" class="credential-note">{{ session.note }}</p>
        </div>
        <div class="session-progress-box">
          <div class="progress-label"><span data-testid="cue-position">第 {{ position }} / {{ total }} 处提示</span><span>已确认 {{ confirmedCount }} 处</span></div>
          <div class="track session-track" data-testid="session-progress" :aria-valuenow="confirmedCount" aria-valuemin="0" :aria-valuemax="total" role="progressbar" aria-label="整份凭证的领读进度">
            <div class="track-fill" :style="{ width: (sessionProgress * 100).toFixed(2) + '%' }"></div>
          </div>
        </div>
      </div>

      <div v-if="session.recoveryPending" class="recovery-banner" role="status" data-testid="recovery-notice">
        <strong>已恢复到第一处没确认的提示。</strong>
        <span>意外中断前这一处已经等了多久无法确定，倒计时没有擅自续跑；请领读人决定何时往下走——可以直接确认本处，也可以按签发留时重新计时。</span>
      </div>

      <div class="cue-stage" :data-mode="session.mode">
        <p class="cue-meta" data-testid="cue-meta">
          <span class="cue-tag">{{ cue.section }}</span>
          <span>{{ cue.group }}</span>
          <span class="voice-tag" :data-voice="cue.voices">{{ cue.voices }}</span>
          <span>第 {{ cue.lineNo }} / {{ cue.lineCount }} 行</span>
        </p>
        <p class="cue-text" data-testid="cue-text" aria-live="polite">{{ cue.text }}</p>
        <p v-if="cue.note" class="cue-note" data-testid="cue-note">助教提示：{{ cue.note }}</p>

        <div class="timing-box" data-testid="cue-timing">
          <div class="countdown" data-testid="countdown" :data-mode="session.mode" :data-remaining-ms="Math.round(remainingMs)" :data-dwell-ms="Math.round(cue.dwellMs)">
            {{ formatSeconds(remainingSeconds) }}<span class="countdown-unit">秒</span>
          </div>
          <div class="timing-detail">
            <p class="timing-plan">签发留时 <strong>{{ formatSeconds(cue.dwellMs / 1000) }} 秒</strong></p>
            <ul class="timing-breakdown">
              <li>朗读 {{ formatSeconds(cue.readMs / 1000) }} 秒</li>
              <li v-if="cue.pauseMs > 0">标点停顿 {{ formatSeconds(cue.pauseMs / 1000) }} 秒</li>
              <li v-if="cue.breathMs > 0">换气 {{ formatSeconds(cue.breathMs / 1000) }} 秒</li>
              <li v-if="cue.qaMs > 0" class="qa-beat">问答接话 {{ formatSeconds(cue.qaMs / 1000) }} 秒</li>
            </ul>
            <div class="track cue-track" data-testid="cue-progress" role="progressbar" aria-label="本处留时进度" :aria-valuenow="Math.round(cueProgress * 100)" aria-valuemin="0" aria-valuemax="100">
              <div class="track-fill" :style="{ width: (cueProgress * 100).toFixed(2) + '%' }"></div>
            </div>
            <p class="pacing-hint" data-testid="pacing-hint">
              <template v-if="session.mode === 'live'">留时到点会自动确认并进入下一处；领读人也可以确认后提前继续。问答切到后台时计时按截止时间计算，回到本页接着等剩下的时间。</template>
              <template v-else>恢复后不自动计时：请领读人确认节奏，或按签发留时为本处重新计时。</template>
            </p>
          </div>
        </div>

        <div class="cue-actions">
          <AppButton primary data-testid="confirm-cue" class="confirm-button" @click="player.confirmCurrentCue()">确认本处，继续下一处</AppButton>
          <AppButton v-if="session.mode === 'manual'" secondary data-testid="start-timer" @click="player.startCueTimer()">按签发留时开始计时</AppButton>
        </div>
      </div>

      <ol class="cue-rail" aria-label="全部领读提示" data-testid="cue-rail">
        <li
          v-for="(item, index) in session.script.cues"
          :key="item.id"
          class="cue-rail-item"
          :class="{ confirmed: session.confirmedIds.includes(item.id), current: item.id === session.currentId }"
          :data-testid="'cue-item'"
          :data-index="index"
          :data-state="item.id === session.currentId ? 'current' : session.confirmedIds.includes(item.id) ? 'confirmed' : 'pending'"
          :aria-current="item.id === session.currentId ? 'step' : undefined"
        >
          <span class="rail-index">{{ session.confirmedIds.includes(item.id) ? '✓' : index + 1 }}</span>
          <span class="rail-text">{{ item.text }}</span>
        </li>
      </ol>
    </section>

    <!-- 完成 -->
    <section v-else-if="session.status === 'done'" class="done-panel panel" data-testid="session-done">
      <span class="done-mark" aria-hidden="true">✓</span>
      <h2>本轮领读完成</h2>
      <p>《{{ session.title }}》全部 {{ total }} 处提示都已确认，进度已保存在本机。</p>
      <div class="actions action-row">
        <AppButton primary data-testid="restart-session" @click="player.restartCurrent()">重新开始本凭证</AppButton>
        <AppButton secondary data-testid="open-other-after-done" @click="triggerFile">打开另一份凭证</AppButton>
        <RouterLink class="app-link" to="/">返回首页</RouterLink>
      </div>
    </section>
  </main>
</template>
