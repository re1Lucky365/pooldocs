export interface Book {
  title: string
  copies: number
}

export function borrow(book: Book): Book {
  if (book.copies <= 0) throw new Error('No copies available')
  return { ...book, copies: book.copies - 1 }
}
