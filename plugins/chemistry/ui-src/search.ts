import { app, readStructure } from './common'
import { structureEditor } from './editor'

// A page: draw a structure, then go to the search with it as a query.
const root = app()
document.body.classList.add('search-page')
root.innerHTML = `
  <div class="search">
    <div id="editor"></div>
    <div class="search-actions">
      <span id="mode"></span>
      <span data-sb-button="Search" data-primary id="go"></span>
      <span id="error" class="err" role="alert"></span>
    </div>
  </div>`
sheetbase.ui.buttons(root)

const mode = sheetbase.ui.segment({
  label: 'Kind of match',
  options: [
    { value: 'sub', label: 'Contains' },
    { value: 'sim', label: 'Similar' },
  ],
})
root.querySelector('#mode')!.replaceWith(mode)

const canvas = structureEditor(root.querySelector<HTMLElement>('#editor')!)
const error = root.querySelector<HTMLElement>('#error')!

root.querySelector('#editor')!.addEventListener('pointerup', () => {
  error.textContent = ''
})

root.querySelector('#go')!.addEventListener('click', () => {
  const molecule = canvas.getMolecule()

  if (molecule.getAllAtoms() === 0 || !readStructure(molecule.toMolfile())) {
    error.textContent = 'Draw a structure first.'

    return
  }
  error.textContent = ''
  // SMILES, not a molfile: it reads as a query and fits in an address.
  const query = `${mode.value}:${molecule.toIsomericSmiles()}`

  sheetbase.navigate(`/search?q=${encodeURIComponent(query)}`)
})
