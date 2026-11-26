// Web half of the {{title}} bundle: registers a minimal decoration above the
// composer. Keep the factory free of side effects; register styles, timers,
// and listeners inside apply with ctx.effect / ctx.on.
window.__ModuleLoader__.load({
  id: '{{package}}',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    function Decoration() {
      return h('svg', {
        viewBox: '0 0 64 64',
        width: 40,
        height: 40,
        'aria-hidden': true,
        style: { display: 'block', pointerEvents: 'none' },
      }, h('circle', { cx: 32, cy: 32, r: 24, fill: 'hsl({{hue}}, 62%, 52%)' }))
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: '{{id}}',
          order: 5,
        }, Decoration))
      },
    }
  },
})
