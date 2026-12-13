import { useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { storagePlanStore, useSurveyorStore as workloadPlanStore } from '../state/store'
import { rememberVisitChoice, shouldPrompt, type VisitChoice } from '../state/returning-visit'

function initialOpen(): boolean {
  try { return shouldPrompt(window.localStorage, window.sessionStorage) } catch { return false }
}

/**
 * On load with saved settings, asks to keep or reset them. Nothing is deleted unless the user picks
 * "Start fresh"; Escape and clicking outside do not choose. The choice lasts for this visit only.
 */
export default function ReturningVisitPrompt() {
  const [open, setOpen] = useState(initialOpen)
  if (!open) return null
  const choose = (choice: VisitChoice) => {
    if (choice === 'fresh') { workloadPlanStore.getState().resetAll(); storagePlanStore.getState().resetAll() }
    try { rememberVisitChoice(window.sessionStorage, choice) } catch { /* ignore */ }
    setOpen(false)
  }
  return <Dialog.Root open onOpenChange={() => { /* only the two buttons close it */ }}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/50 no-print" />
      <Dialog.Content
        data-testid="returning-visit-prompt"
        onEscapeKeyDown={e => e.preventDefault()}
        onPointerDownOutside={e => e.preventDefault()}
        onInteractOutside={e => e.preventDefault()}
        className="fixed left-1/2 top-1/2 z-[60] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-lg bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 p-6 shadow-xl no-print"
      >
        <Dialog.Title className="text-lg font-semibold">Welcome back</Dialog.Title>
        <Dialog.Description className="mt-2 text-sm text-gray-600 dark:text-gray-300">
          This browser has plan settings saved from an earlier visit. Keep them to carry on, or start fresh to clear them and begin with the defaults. Nothing is removed unless you choose Start fresh. Download a project first if you want a copy.
        </Dialog.Description>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" className="action-secondary" onClick={() => choose('fresh')}>Start fresh</button>
          <button type="button" className="action" autoFocus onClick={() => choose('keep')}>Keep my settings</button>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
}
