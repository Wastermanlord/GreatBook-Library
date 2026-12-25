import { app } from './app'
import { backup } from './backup'
import { clipboard } from './clipboard'
import { content } from './content'
import { diagnostics } from './diagnostics'
import { files } from './files'
import { platform } from './platform'
import { share } from './share'
import { storage } from './storage'
import { updates } from './updates'

export const greatbookNative = {
  platform,
  app,
  storage,
  content,
  share,
  files,
  clipboard,
  backup,
  diagnostics,
  updates,
  getAppInfo: platform.getInfo.bind(platform),
  isTauri: platform.isTauri,
}
