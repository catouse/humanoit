// Keep the solver, saved targets and native rig in their original units.
export const globalSize={label:'Global size',unit:'×',min:.1,max:10,step:.01}

export function globalScale(state){
  const x=state?.globalScale
  return Number.isFinite(x)?Math.min(globalSize.max,Math.max(globalSize.min,x)):1
}

export function fittedHeight(model){
  // Momentum keys controls by name. Epic stores height at index zero.
  return model.values?.height??model.values?.[0]
}
