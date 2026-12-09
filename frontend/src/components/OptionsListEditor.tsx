import { Plus, X } from 'lucide-react'

type Props = {
  options: string[]
  onChange: (nextOptions: string[]) => void
  minOptions?: number
  maxOptions?: number
  placeholders?: string[]
  hint?: string
}

/** Keep the selected correct answer aligned when options are edited, added, or removed. */
export function syncAnswerWithOptions(
  prevOptions: string[],
  nextOptions: string[],
  currentAnswer: string,
  setAnswer: (value: string) => void,
) {
  const cleanNext = nextOptions.map((item) => item.trim()).filter(Boolean)
  if (!currentAnswer) {
    setAnswer(cleanNext[0] || '')
    return
  }
  if (cleanNext.includes(currentAnswer)) return

  // If the user edited the text of the option that was selected as the answer, track its new text.
  const changedIndex = prevOptions.findIndex(
    (item, index) => item.trim() === currentAnswer && nextOptions[index] !== undefined,
  )
  if (changedIndex >= 0 && nextOptions[changedIndex].trim()) {
    setAnswer(nextOptions[changedIndex].trim())
    return
  }
  setAnswer(cleanNext[0] || '')
}

export default function OptionsListEditor({
  options,
  onChange,
  minOptions = 2,
  maxOptions = 6,
  placeholders = [],
  hint = 'Add 2–6 clear choices. Use + to add another option.',
}: Props) {
  function updateOption(index: number, value: string) {
    const next = [...options]
    next[index] = value
    onChange(next)
  }

  function addOption() {
    if (options.length >= maxOptions) return
    onChange([...options, ''])
  }

  function removeOption(index: number) {
    if (options.length <= minOptions) return
    onChange(options.filter((_, idx) => idx !== index))
  }

  return (
    <div className="full-field options-editor-field">
      <div className="options-editor-head">
        <span className="field-label">
          Options <span className="field-hint">{hint}</span>
        </span>
        <button
          type="button"
          className="filter-btn add-option-btn"
          disabled={options.length >= maxOptions}
          onClick={addOption}
        >
          <Plus size={14} /> Add option
        </button>
      </div>

      <div className="options-editor-list">
        {options.map((value, index) => (
          <div className="option-input-row" key={index}>
            <span className="option-letter-badge" aria-hidden="true">
              {String.fromCharCode(65 + index)}
            </span>
            <input
              type="text"
              required
              maxLength={240}
              aria-label={`Option ${String.fromCharCode(65 + index)}`}
              value={value}
              onChange={(event) => updateOption(index, event.target.value)}
              placeholder={placeholders[index] || `Option ${String.fromCharCode(65 + index)}`}
            />
            {options.length > minOptions && (
              <button
                type="button"
                className="icon-btn delete-question"
                aria-label={`Remove option ${String.fromCharCode(65 + index)}`}
                onClick={() => removeOption(index)}
              >
                <X size={14} />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
