/** Localized copy for the browser page served by the local loopback callback. */
export const callbackCopy = {
  en: {
    successTitle: 'Signed in to LePal',
    failureTitle: 'Sign-in could not be completed',
    success: 'Your LePal app is now signed in. You can close this tab and return to LePal.',
    cancelled: 'Sign-in was cancelled. Return to LePal and try again.',
    expired: 'This sign-in link is invalid, expired, or already used. Return to LePal and try again.',
    failed: 'Sign-in could not be completed. Return to LePal and try again.',
  },
  zh: {
    successTitle: 'LePal 登录成功',
    failureTitle: '未能完成登录',
    success: 'LePal 应用已登录。现在可以关闭此标签页并返回 LePal。',
    cancelled: '登录已取消。请返回 LePal 重试。',
    expired: '此登录链接无效、已过期或已被使用。请返回 LePal 重试。',
    failed: '未能完成登录。请返回 LePal 重试。',
  },
} as const
