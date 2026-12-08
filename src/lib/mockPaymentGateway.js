export async function charge({ decline = false } = {}) {
  return { success: decline !== true };
}

export async function refund({ fail = false } = {}) {
  return { success: fail !== true };
}