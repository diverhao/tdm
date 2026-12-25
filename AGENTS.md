# TDM coding conventions

- AI agents must obtain the user's explicit approval before creating any new
  file or class. This includes adding a new class to an existing file.
- Prefer independent concrete classes. Avoid parent/child hierarchies and
  abstract base classes. Classes with similar responsibilities can each define
  their own methods. Use composition or small functions for shared behavior
  when that makes the code clearer.
- Keep the main and renderer processes independent. Neither process may import,
  re-export, or otherwise reference code from the other, including types.
  Exchange data through IPC. Put shared contracts and process-independent
  helpers in `src/common`, which must remain independent of both processes.
- Generally keep one class per file and name the file after that class.
  Related types, constants, and other definitions can live alongside it.
