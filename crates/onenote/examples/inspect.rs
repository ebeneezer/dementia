use dementia_onenote::Book;
use std::path::Path;
fn main() {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let book = Book::read(Path::new(&args[0])).unwrap();
    if let Some(index) = args.get(1) {
        use std::io::Write;
        std::io::stdout()
            .write_all(&book.resource(index.parse().unwrap()).unwrap())
            .unwrap();
    } else {
        println!("{}", serde_json::to_string(&book).unwrap())
    }
}
