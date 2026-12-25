import { app } from './common'

// A settings page. What it keeps lives in this browser (setState).
interface State {
  windows: number
}
const root = app()
root.innerHTML = `
  <div class="col" style="max-width:360px">
    <div id="field"></div>
    <div class="muted">Kept in this browser, for you.</div>
  </div>`
const select = sheetbase.ui.select({
  label: 'Windows around the ring',
  options: ['24', '48', '96'],
  value: '48',
  onChange: (value) => {
    sheetbase.setState({ windows: Number(value) } satisfies State)
    sheetbase.notify('Saved', 'success')
  },
})
root
  .querySelector('#field')!
  .replaceWith(sheetbase.ui.field('Windows around the ring', select))
sheetbase.onContext<Record<string, unknown>, State>((_context, state) => {
  select.value = String(state?.windows ?? 48)
})
