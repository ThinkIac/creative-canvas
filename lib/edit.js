import { parseSpec } from './protocol.js'

export function editLayers(input, operations) {
  const spec = parseSpec(input)
  if (!Array.isArray(operations) || !operations.length || operations.length > 100) throw new Error('Informe de 1 a 100 operações')
  for (const op of operations) {
    if (op.action === 'document') {
      if (!op.changes || Object.keys(op.changes).some(k => !['name', 'width', 'height', 'duration', 'fps'].includes(k))) throw new Error('Propriedade de documento inválida')
      spec.document = { ...spec.document, ...op.changes }; spec.version = '2.0'; continue
    }
    if (op.action === 'asset') {
      if (!op.asset?.id || spec.assets.some(a => a.id === op.asset.id)) throw new Error('Asset inválido ou duplicado')
      spec.assets.push(op.asset); spec.version = '2.0'; continue
    }
    const index = spec.layers.findIndex(layer => layer.id === op.id)
    if (op.action === 'add') {
      if (!op.layer?.id || spec.layers.some(layer => layer.id === op.layer.id)) throw new Error('ID de camada ausente ou duplicado')
      if (!['text', 'image', 'shape', 'iconify', 'video', 'audio', 'model3d'].includes(op.layer.type) || spec.layers.length >= 100) throw new Error('Camada inválida ou limite excedido')
      spec.layers.push(op.layer)
    } else {
      if (index < 0) throw new Error(`Camada não encontrada: ${op.id}`)
      if (op.action === 'update') {
        if (!op.changes || 'id' in op.changes || 'type' in op.changes) throw new Error('Preserve id e type na atualização')
        const layer = spec.layers[index]
        spec.layers[index] = { ...layer, ...op.changes }
        for (const key of ['stroke', 'crop', 'animation', 'timing']) if (op.changes[key]) spec.layers[index][key] = { ...layer[key], ...op.changes[key] }
        if (op.changes.keyframes) spec.layers[index].keyframes = op.changes.keyframes
      } else if (op.action === 'split') {
        const layer = spec.layers[index], start = layer.timing.start, end = start + (layer.timing.duration ?? spec.document.duration - start)
        if (!Number.isFinite(op.time) || op.time <= start || op.time >= end || !op.newId || spec.layers.some(l => l.id === op.newId) || spec.layers.length >= 100) throw new Error('Corte inválido')
        const leftDuration = op.time - start
        spec.layers.splice(index, 1, { ...layer, timing: { ...layer.timing, duration: leftDuration } }, { ...layer, id: op.newId, timing: { start: op.time, duration: end - op.time, offset: layer.timing.offset + leftDuration * (layer.playbackRate || 1) } })
      } else if (op.action === 'remove') spec.layers.splice(index, 1)
      else if (op.action === 'move') {
        if (!Number.isInteger(op.index) || op.index < 0 || op.index >= spec.layers.length) throw new Error('Índice de destino inválido')
        const [layer] = spec.layers.splice(index, 1)
        spec.layers.splice(op.index, 0, layer)
      } else throw new Error(`Operação inválida: ${op.action}`)
    }
  }
  spec.pages[0].layers = spec.layers
  spec.pages[0].canvas = spec.canvas || spec.pages[0].canvas
  return parseSpec(spec)
}
