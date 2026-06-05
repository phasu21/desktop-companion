export interface PersistencePort {
  load(): string | null;
  save(serialized: string): void;
}

export class InMemoryPersistence implements PersistencePort {
  constructor(private data: string | null = null) {}
  load(): string | null {
    return this.data;
  }
  save(serialized: string): void {
    this.data = serialized;
  }
}
