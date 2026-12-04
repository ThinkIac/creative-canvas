// ActiveSelection temporarily stores member coordinates relative to its own
// origin. Timeline poses are in scene coordinates, so release it while poses
// are applied and restore it afterwards.
export function releaseActiveSelection(canvas) {
  const selection = canvas.getActiveObject()
  if (selection?.type !== 'activeselection') return null
  const ids = canvas.getActiveObjects().map(object => object.data?.id).filter(Boolean)
  canvas.discardActiveObject()
  return ids
}

export function restoreActiveSelection(canvas, fabric, ids) {
  if (!ids) return
  const members = canvas.getObjects().filter(object => ids.includes(object.data?.id) && object.visible)
  if (members.length > 1) canvas.setActiveObject(new fabric.ActiveSelection(members, { canvas }))
  else if (members.length === 1) canvas.setActiveObject(members[0])
}
