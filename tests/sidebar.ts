import type {Page} from '@playwright/test'

// Use the three-column view for tests that work in the tree and list together.
export async function pinFolders(page: Page) {
  await page.getByRole('button',{name:'Ordner',exact:true}).click()
  await page.getByRole('button',{name:'Ordnerleiste fixieren'}).click()
}
