import type { HTMLAttributes, KeyboardEvent, ReactElement } from 'react'
import {
  Children,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react'
import { mergeProps } from '@base-ui/react/merge-props'
import { useRender } from '@base-ui/react/use-render'

import { cn } from '#/lib/utils'

type StepperOrientation = 'horizontal' | 'vertical'

type StepState = 'active' | 'completed' | 'inactive' | 'loading'

type StepIndicators = {
  active?: React.ReactNode
  completed?: React.ReactNode
  inactive?: React.ReactNode
  loading?: React.ReactNode
}

const NO_INDICATORS: StepIndicators = {}

type StepperFocusActions = {
  focusNext: (currentIdx: number) => void
  focusPrev: (currentIdx: number) => void
  focusFirst: () => void
  focusLast: () => void
}

interface StepperContextValue extends StepperFocusActions {
  activeStep: number
  setActiveStep: (step: number) => void
  stepsCount: number
  orientation: StepperOrientation
  registerTrigger: (step: number, node: HTMLButtonElement | null) => void

  triggerNodes: HTMLButtonElement[]

  triggerSteps: number[]
  indicators: StepIndicators
}

type TriggerMap = ReadonlyMap<number, HTMLButtonElement>

interface StepItemContextValue {
  step: number
  state: StepState
  isDisabled: boolean
  isLoading: boolean
}

const StepperContext = createContext<StepperContextValue | undefined>(undefined)

const StepItemContext = createContext<StepItemContextValue | undefined>(
  undefined,
)

function useStepper() {
  const ctx = useContext(StepperContext)

  if (!ctx) throw new Error('useStepper must be used within a Stepper')

  return ctx
}

function useStepItem() {
  const ctx = useContext(StepItemContext)

  if (!ctx) throw new Error('useStepItem must be used within a StepperItem')

  return ctx
}

function isStepperItem(child: React.ReactNode): child is ReactElement {
  return isValidElement(child) && child.type === StepperItem
}

function handleTriggerKeyDown(
  event: KeyboardEvent<HTMLButtonElement>,
  index: number,
  focus: StepperFocusActions,
  select: () => void,
): void {
  switch (event.key) {
    case 'ArrowRight':
    case 'ArrowDown':
      event.preventDefault()

      if (index !== -1) focus.focusNext(index)
      break
    case 'ArrowLeft':
    case 'ArrowUp':
      event.preventDefault()

      if (index !== -1) focus.focusPrev(index)
      break
    case 'Home':
      event.preventDefault()
      focus.focusFirst()
      break
    case 'End':
      event.preventDefault()
      focus.focusLast()
      break
    case 'Enter':
    case ' ':
      event.preventDefault()
      select()
      break
  }
}

interface StepperProps extends HTMLAttributes<HTMLDivElement> {
  defaultValue?: number
  value?: number
  onValueChange?: (value: number) => void
  orientation?: StepperOrientation
  indicators?: StepIndicators
}

function Stepper({
  defaultValue = 1,
  value,
  onValueChange,
  orientation = 'horizontal',
  className,
  children,
  indicators = NO_INDICATORS,
  ...props
}: StepperProps) {
  const [activeStep, setActiveStep] = useState(defaultValue)

  const [triggers, setTriggers] = useState<TriggerMap>(() => new Map())

  const registerTrigger = useCallback(
    (step: number, node: HTMLButtonElement | null) => {
      setTriggers((prev) => {
        const current = prev.get(step)

        if (node === null) {
          if (current === undefined) return prev

          const next = new Map(prev)
          next.delete(step)

          return next
        }

        if (current === node) return prev

        const next = new Map(prev)
        next.set(step, node)

        return next
      })
    },
    [],
  )

  const orderedTriggers = useMemo(
    () => [...triggers.entries()].sort(([left], [right]) => left - right),
    [triggers],
  )

  const triggerNodes = useMemo(
    () => orderedTriggers.map(([, node]) => node),
    [orderedTriggers],
  )

  const triggerSteps = useMemo(
    () => orderedTriggers.map(([step]) => step),
    [orderedTriggers],
  )

  const handleSetActiveStep = useCallback(
    (step: number) => {
      if (value === undefined) {
        setActiveStep(step)
      }

      onValueChange?.(step)
    },
    [value, onValueChange],
  )

  const currentStep = value ?? activeStep

  const focusTrigger = useCallback(
    (idx: number) => {
      triggerNodes[idx]?.focus()
    },
    [triggerNodes],
  )

  const focusNext = useCallback(
    (currentIdx: number) =>
      focusTrigger((currentIdx + 1) % triggerNodes.length),
    [focusTrigger, triggerNodes.length],
  )

  const focusPrev = useCallback(
    (currentIdx: number) =>
      focusTrigger(
        (currentIdx - 1 + triggerNodes.length) % triggerNodes.length,
      ),
    [focusTrigger, triggerNodes.length],
  )

  const focusFirst = useCallback(() => focusTrigger(0), [focusTrigger])

  const focusLast = useCallback(
    () => focusTrigger(triggerNodes.length - 1),
    [focusTrigger, triggerNodes.length],
  )

  const focusActions = useMemo<StepperFocusActions>(
    () => ({ focusNext, focusPrev, focusFirst, focusLast }),
    [focusNext, focusPrev, focusFirst, focusLast],
  )

  const contextValue = useMemo<StepperContextValue>(
    () => ({
      activeStep: currentStep,
      setActiveStep: handleSetActiveStep,
      stepsCount: Children.toArray(children).filter(isStepperItem).length,
      orientation,
      registerTrigger,
      triggerNodes,
      triggerSteps,
      ...focusActions,
      indicators,
    }),
    [
      currentStep,
      handleSetActiveStep,
      children,
      orientation,
      registerTrigger,
      triggerNodes,
      triggerSteps,
      focusActions,
      indicators,
    ],
  )

  return (
    <StepperContext.Provider value={contextValue}>
      <div
        role="tablist"
        aria-orientation={orientation}
        data-slot="stepper"
        className={cn('w-full', className)}
        data-orientation={orientation}
        {...props}
      >
        {children}
      </div>
    </StepperContext.Provider>
  )
}

interface StepperItemProps extends React.HTMLAttributes<HTMLDivElement> {
  step: number
  completed?: boolean
  disabled?: boolean
  loading?: boolean
}

function StepperItem({
  step,
  completed = false,
  disabled = false,
  loading = false,
  className,
  children,
  ...props
}: StepperItemProps) {
  const { activeStep } = useStepper()

  const state: StepState =
    completed || step < activeStep
      ? 'completed'
      : activeStep === step
        ? 'active'
        : 'inactive'

  const isLoading = loading && step === activeStep

  const itemContext = useMemo<StepItemContextValue>(
    () => ({ step, state, isDisabled: disabled, isLoading }),
    [step, state, disabled, isLoading],
  )

  return (
    <StepItemContext.Provider value={itemContext}>
      <div
        data-slot="stepper-item"
        className={cn(
          'group/step flex items-center justify-center not-last:flex-1 group-data-[orientation=horizontal]/stepper-nav:flex-row group-data-[orientation=vertical]/stepper-nav:flex-col',
          className,
        )}
        data-state={state}
        {...(isLoading ? { 'data-loading': true } : {})}
        {...props}
      >
        {children}
      </div>
    </StepItemContext.Provider>
  )
}

type StepperTriggerProps = useRender.ComponentProps<'button'>

function StepperTrigger({
  className,
  children,
  tabIndex,
  render,
  ...props
}: StepperTriggerProps) {
  const { state, isLoading, step, isDisabled } = useStepItem()
  const stepperCtx = useStepper()

  const { setActiveStep, activeStep, registerTrigger, triggerSteps } =
    stepperCtx

  const isSelected = activeStep === step
  const id = `stepper-tab-${step}`
  const panelId = `stepper-panel-${step}`

  const triggerRef = useCallback(
    (element: HTMLButtonElement | null) => registerTrigger(step, element),
    [registerTrigger, step],
  )

  const myIdx = triggerSteps.indexOf(step)

  const select = useCallback(() => setActiveStep(step), [setActiveStep, step])

  const defaultProps = {
    role: 'tab',
    id,
    'aria-selected': isSelected,
    'aria-controls': panelId,
    tabIndex: tabIndex ?? (isSelected ? 0 : -1),
    'data-slot': 'stepper-trigger',
    'data-state': state,
    'data-loading': isLoading,
    className: cn(
      'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus inline-flex cursor-pointer items-center outline-none focus-visible:z-10 disabled:pointer-events-none disabled:opacity-60',
      'gap-2.5 rounded-full',
      className,
    ),
    onClick: select,
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) =>
      handleTriggerKeyDown(event, myIdx, stepperCtx, select),
    disabled: isDisabled,
    children,
  }

  return useRender({
    defaultTagName: 'button',
    render,
    ref: triggerRef,
    props: mergeProps<'button'>(defaultProps, props),
  })
}

function StepperIndicator({
  children,
  className,
}: React.ComponentProps<'div'>) {
  const { state, isLoading } = useStepItem()
  const { indicators } = useStepper()

  const indicator =
    (isLoading && indicators.loading) ||
    (state === 'completed' && indicators.completed) ||
    (state === 'active' && indicators.active) ||
    (state === 'inactive' && indicators.inactive)

  return (
    <div
      data-slot="stepper-indicator"
      data-state={state}
      className={cn(
        'border-border-strong bg-surface text-fg-muted data-[state=completed]:border-fg-muted data-[state=completed]:bg-fg-muted data-[state=completed]:text-surface data-[state=active]:border-accent-strong data-[state=active]:bg-accent-strong data-[state=active]:text-on-accent relative flex size-6 shrink-0 items-center justify-center overflow-hidden',
        'rounded-full text-xs',
        className,
      )}
    >
      <div className="absolute">{indicator || children}</div>
    </div>
  )
}

function StepperSeparator({ className }: React.ComponentProps<'div'>) {
  const { state } = useStepItem()

  return (
    <div
      data-slot="stepper-separator"
      data-state={state}
      className={cn(
        'bg-border-strong m-0.5 rounded-sm group-data-[orientation=horizontal]/stepper-nav:h-0.5 group-data-[orientation=horizontal]/stepper-nav:flex-1 group-data-[orientation=vertical]/stepper-nav:h-12 group-data-[orientation=vertical]/stepper-nav:w-0.5',
        className,
      )}
    />
  )
}

function StepperTitle({ children, className }: React.ComponentProps<'h3'>) {
  const { state } = useStepItem()

  return (
    <h3
      data-slot="stepper-title"
      data-state={state}
      className={cn('text-label leading-none font-medium', className)}
    >
      {children}
    </h3>
  )
}

function StepperDescription({
  children,
  className,
}: React.ComponentProps<'div'>) {
  const { state } = useStepItem()

  return (
    <div
      data-slot="stepper-description"
      data-state={state}
      className={cn('text-fg-muted text-label', className)}
    >
      {children}
    </div>
  )
}

function StepperNav({ children, className }: React.ComponentProps<'nav'>) {
  const { activeStep, orientation } = useStepper()

  return (
    <nav
      data-slot="stepper-nav"
      data-state={activeStep}
      data-orientation={orientation}
      className={cn(
        'group/stepper-nav inline-flex data-[orientation=horizontal]:w-full data-[orientation=horizontal]:flex-row data-[orientation=vertical]:flex-col',
        className,
      )}
    >
      {children}
    </nav>
  )
}

function StepperPanel({ children, className }: React.ComponentProps<'div'>) {
  const { activeStep } = useStepper()

  return (
    <div
      data-slot="stepper-panel"
      data-state={activeStep}
      className={cn('w-full', className)}
    >
      {children}
    </div>
  )
}

interface StepperContentProps extends React.ComponentProps<'div'> {
  value: number
  forceMount?: boolean
}

function StepperContent({
  value,
  forceMount,
  children,
  className,
}: StepperContentProps) {
  const { activeStep } = useStepper()
  const isActive = value === activeStep

  if (!forceMount && !isActive) {
    return null
  }

  return (
    <div
      data-slot="stepper-content"
      data-state={activeStep}
      className={cn('w-full', className, !isActive && forceMount && 'hidden')}
      hidden={!isActive && forceMount}
    >
      {children}
    </div>
  )
}

export {
  useStepper,
  useStepItem,
  Stepper,
  StepperItem,
  StepperTrigger,
  StepperIndicator,
  StepperSeparator,
  StepperTitle,
  StepperDescription,
  StepperPanel,
  StepperContent,
  StepperNav,
  type StepperProps,
  type StepperItemProps,
  type StepperTriggerProps,
  type StepperContentProps,
}
