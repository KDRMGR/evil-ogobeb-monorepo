const GRADIENTS = [
  'from-[#06B883] to-[#EB1B8C]',
  'from-[#EB1B8C] to-[#FFA63C]',
  'from-[#3AA0FF] to-[#06B883]',
  'from-[#32D583] to-[#3AA0FF]',
  'from-[#F8BE30] to-[#EB1B8C]',
]

export default function Avatar({ name = '?', size = 40, ring = false, index = 0 }) {
  const initial = name.trim().charAt(0).toUpperCase() || '?'
  const g = GRADIENTS[index % GRADIENTS.length]
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${g} font-semibold text-white ${ring ? 'ring-2 ring-live' : ''}`}
      style={{ width: size, height: size, fontSize: size * 0.42 }}
      aria-hidden="true"
    >
      {initial}
    </span>
  )
}
