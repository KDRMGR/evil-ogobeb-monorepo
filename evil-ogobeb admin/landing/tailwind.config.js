/** Design tokens taken from the BEBOGO LIVE logo (landing/public/logo-600.png):
 *  black ground, emerald green, metallic gold and hot magenta. Token names are
 *  kept (brand = emerald, gold, magenta) so components need no change. */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#040806',
        'bg-elevated': '#09110D',
        surface: '#0E1812',
        'surface-alt': '#14241B',
        card: '#0C150F',
        stroke: '#1E3328',
        brand: {
          DEFAULT: '#06B883',
          deep: '#047857',
          bright: '#34E0B0',
          violet: '#0A9467',
        },
        magenta: '#EB1B8C',
        pink: '#F43F9D',
        gold: {
          DEFAULT: '#F8BE30',
          deep: '#D8961B',
        },
        live: '#FF2D55',
        diamond: '#43B0FF',
        success: '#32D583',
        danger: '#FF4D4F',
        ink: {
          primary: '#F4FAF6',
          secondary: '#A9C4B6',
          muted: '#6F8C7D',
        },
      },
      fontFamily: {
        sans: ['Poppins', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'Helvetica', 'Arial', 'sans-serif'],
      },
      borderRadius: {
        xl2: '20px',
        xl3: '28px',
      },
      boxShadow: {
        glow: '0 0 60px -10px rgba(6, 184, 131, 0.40)',
        'glow-gold': '0 0 50px -12px rgba(248, 190, 48, 0.35)',
        card: '0 8px 30px rgba(0, 0, 0, 0.35)',
      },
      backgroundImage: {
        'brand-gradient': 'linear-gradient(135deg, #034C37 0%, #047857 55%, #0A9467 100%)',
        'logo-gradient': 'linear-gradient(110deg, #34E0B0 0%, #F8BE30 55%, #F2359B 100%)',
        'primary-gradient': 'linear-gradient(90deg, #0A9467 0%, #05694B 100%)',
        'gold-gradient': 'linear-gradient(135deg, #FFE27A 0%, #F8BE30 55%, #D8961B 100%)',
        'hero-glow': 'radial-gradient(circle at 50% 0%, #0C3A2A 0%, #040806 70%)',
      },
      maxWidth: {
        content: '1180px',
      },
    },
  },
  plugins: [],
}
