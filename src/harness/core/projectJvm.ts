// ============================================================
// projectJvm.ts -- what a Maven or Gradle project is and which checks it has.
// Maven's package and Gradle's build run the whole test suite, so each also
// gets a typecheck that only compiles the code and its tests: the quick proof
// apply_changes runs after an edit. Android modules have no testClasses task.
// ============================================================

/** The folder being looked at: which files it holds, and their text. */
export interface JvmFolder {
  has(name: string): boolean;
  read(name: string): Promise<string | undefined>;
}

export interface JvmCheck {
  id: "typecheck" | "test" | "build";
  program: string;
  args: string[];
  source: string;
  note?: string;
  /** The test check's runner, which run_check can narrow to one test class. */
  runner?: "maven" | "gradle";
}

const COMPILE_ONLY = "compiles the code and its tests without running them";

export async function detectJvmProject(folder: JvmFolder): Promise<{ kinds: string[]; checks: JvmCheck[] }> {
  const kinds: string[] = [];
  const checks: JvmCheck[] = [];
  if (folder.has("pom.xml")) {
    kinds.push("java (maven)");
    const program = folder.has("mvnw") ? "./mvnw" : "mvn";
    const source = "pom.xml";
    checks.push({ id: "typecheck", program, args: ["-q", "test-compile"], source, note: COMPILE_ONLY });
    checks.push({ id: "test", program, args: ["test"], source, runner: "maven" }, { id: "build", program, args: ["package"], source });
  }
  const gradleFile = folder.has("build.gradle.kts") ? "build.gradle.kts" : folder.has("build.gradle") ? "build.gradle" : undefined;
  if (gradleFile) {
    kinds.push(gradleFile === "build.gradle.kts" ? "kotlin/java (gradle)" : "java (gradle)");
    const program = folder.has("gradlew") ? "./gradlew" : "gradle";
    const source = "build.gradle";
    const android = /com\.android\.|android\s*\{/.test((await folder.read(gradleFile)) ?? "");
    if (!android) checks.push({ id: "typecheck", program, args: ["testClasses"], source, note: COMPILE_ONLY });
    checks.push({ id: "test", program, args: ["test"], source, runner: "gradle" }, { id: "build", program, args: ["build"], source });
  }
  return { kinds, checks };
}
