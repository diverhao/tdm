# TDM coding conventions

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
- Do not try to change, test, assess, or optimize any code in the EDM converter.
  This module should be considered as is. It consists of
  `src/mainProcess/file/EdlConverter.ts`, the `EdlFileConverter*.ts` files, and
  the functions for `.edl` files in `src/mainProcess/file/widgetConverters`. The
  functions for Phoebus files in that folder do not belong to it.
