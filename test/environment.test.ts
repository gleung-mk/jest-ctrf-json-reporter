import { createCtrfJestEnvironment } from "jest-ctrf-json-reporter/environment";
import {
	consumeTestMetadata,
	clearAllMetadata,
} from "jest-ctrf-json-reporter/storage";
import type { Circus } from "@jest/types";

class MockBase {
	global: any = {};
	async setup(): Promise<void> {}
	async teardown(): Promise<void> {}
}

const CtrfEnv = createCtrfJestEnvironment(MockBase as any);

function makeEnv() {
	return new (CtrfEnv as any)(
		{ projectConfig: { rootDir: "/", testEnvironmentOptions: {} } },
		{ testPath: "/example.test.ts" },
	);
}

function makeTestEntry(name: string): Circus.TestEntry {
	const root = { name: "ROOT_DESCRIBE_BLOCK", parent: undefined } as any;
	return { name, parent: root } as any;
}

function makeDescribeEntry(
	name: string,
	parent?: any,
): Circus.DescribeBlock {
	const root = parent ?? ({ name: "ROOT_DESCRIBE_BLOCK", parent: undefined } as any);
	return { name, parent: root } as any;
}

function makeTestInSuite(
	name: string,
	suite: Circus.DescribeBlock,
): Circus.TestEntry {
	return { name, parent: suite } as any;
}

describe("CtrfJestEnvironment hook metadata", () => {
	beforeEach(() => {
		clearAllMetadata();
	});

	it("captures extra() called in beforeEach for the current test", () => {
		const env = makeEnv();
		const test = makeTestEntry("should fetch user");
		const state = { currentlyRunningTest: test } as Circus.State;
		const hook = { type: "beforeEach" } as Circus.Hook;

		env.handleTestEvent({ name: "hook_start", hook }, state);
		env.handleRuntimeMessage({ type: "extra", data: { owner: "alice" } });
		env.handleTestEvent({ name: "hook_success", hook, test }, state);

		env.handleTestEvent({ name: "test_fn_start", test }, state);
		env.handleTestEvent({ name: "test_fn_success", test }, state);
		env.handleTestEvent({ name: "run_finish" }, state);

		const metadata = consumeTestMetadata("should fetch user");
		expect(metadata?.extra).toEqual({ owner: "alice" });
	});

	it("captures extra() called in afterEach for the current test", () => {
		const env = makeEnv();
		const test = makeTestEntry("should update user");
		const state = { currentlyRunningTest: test } as Circus.State;
		const hook = { type: "afterEach" } as Circus.Hook;

		env.handleTestEvent({ name: "test_fn_start", test }, state);
		env.handleTestEvent({ name: "test_fn_success", test }, state);

		env.handleTestEvent({ name: "hook_start", hook }, state);
		env.handleRuntimeMessage({ type: "extra", data: { result: "ok" } });
		env.handleTestEvent({ name: "hook_success", hook, test }, state);

		env.handleTestEvent({ name: "run_finish" }, state);

		const metadata = consumeTestMetadata("should update user");
		expect(metadata?.extra).toEqual({ result: "ok" });
	});

	it("deep merges extra() from beforeEach and the test body", () => {
		const env = makeEnv();
		const test = makeTestEntry("should delete user");
		const state = { currentlyRunningTest: test } as Circus.State;
		const hook = { type: "beforeEach" } as Circus.Hook;

		env.handleTestEvent({ name: "hook_start", hook }, state);
		env.handleRuntimeMessage({ type: "extra", data: { owner: "alice" } });
		env.handleTestEvent({ name: "hook_success", hook, test }, state);

		env.handleTestEvent({ name: "test_fn_start", test }, state);
		env.handleRuntimeMessage({ type: "extra", data: { priority: "P1" } });
		env.handleTestEvent({ name: "test_fn_success", test }, state);

		env.handleTestEvent({ name: "run_finish" }, state);

		const metadata = consumeTestMetadata("should delete user");
		expect(metadata?.extra).toEqual({ owner: "alice", priority: "P1" });
	});
});

describe("CtrfJestEnvironment scope-level extra (beforeAll)", () => {
	beforeEach(() => {
		clearAllMetadata();
	});

	it("propagates scope extra to tests when beforeAll fails", () => {
		const env = makeEnv();
		const suite = makeDescribeEntry("Suite1");
		const test1 = makeTestInSuite("t1", suite);
		const beforeAllHook = { type: "beforeAll" } as Circus.Hook;
		const state = {} as Circus.State;

		env.handleTestEvent({ name: "run_describe_start", describeBlock: suite }, state);
		env.handleTestEvent({ name: "hook_start", hook: beforeAllHook }, state);
		env.handleRuntimeMessage({ type: "extra", data: { owner: "scope-owner@test.com", team: "platform" } });
		env.handleTestEvent({ name: "hook_failure", hook: beforeAllHook, error: new Error("infra fail") } as any, state);
		env.handleTestEvent({ name: "test_start", test: test1 }, state);
		env.handleTestEvent({ name: "test_fn_start", test: test1 }, state);
		env.handleTestEvent({ name: "test_fn_failure", test: test1 }, state);
		env.handleTestEvent({ name: "run_describe_finish", describeBlock: suite }, state);
		env.handleTestEvent({ name: "run_finish" }, state);

		const metadata = consumeTestMetadata("Suite1 t1");
		expect(metadata?.extra).toEqual({ owner: "scope-owner@test.com", team: "platform" });
	});

	it("test-level extra (beforeEach) wins over scope-level extra (beforeAll)", () => {
		const env = makeEnv();
		const suite = makeDescribeEntry("Suite2");
		const test = makeTestInSuite("t3", suite);
		const beforeAllHook = { type: "beforeAll" } as Circus.Hook;
		const beforeEachHook = { type: "beforeEach" } as Circus.Hook;
		const state = { currentlyRunningTest: test } as any;

		env.handleTestEvent({ name: "run_describe_start", describeBlock: suite }, state);
		// beforeAll sets scope-level owner
		env.handleTestEvent({ name: "hook_start", hook: beforeAllHook }, state);
		env.handleRuntimeMessage({ type: "extra", data: { owner: "scope-owner@test.com" } });
		env.handleTestEvent({ name: "hook_success", hook: beforeAllHook, describeBlock: suite } as any, state);
		// test_start records scope ancestry
		env.handleTestEvent({ name: "test_start", test }, state);
		// beforeEach overrides owner at test level
		env.handleTestEvent({ name: "hook_start", hook: beforeEachHook }, state);
		env.handleRuntimeMessage({ type: "extra", data: { owner: "beforeeach-owner@test.com" } });
		env.handleTestEvent({ name: "hook_success", hook: beforeEachHook, test }, state);
		env.handleTestEvent({ name: "test_fn_start", test }, state);
		env.handleTestEvent({ name: "test_fn_success", test }, state);
		env.handleTestEvent({ name: "run_describe_finish", describeBlock: suite }, state);
		env.handleTestEvent({ name: "run_finish" }, state);

		const metadata = consumeTestMetadata("Suite2 t3");
		expect(metadata?.extra).toEqual({ owner: "beforeeach-owner@test.com" });
	});

	it("nested scopes: inner beforeAll overrides same key, inherits unrelated keys", () => {
		const env = makeEnv();
		const outerSuite = makeDescribeEntry("Outer");
		const innerSuite = makeDescribeEntry("Inner", outerSuite);
		const test = makeTestInSuite("t5", innerSuite);
		const beforeAllHook = { type: "beforeAll" } as Circus.Hook;
		const state = {} as Circus.State;

		// Outer scope
		env.handleTestEvent({ name: "run_describe_start", describeBlock: outerSuite }, state);
		env.handleTestEvent({ name: "hook_start", hook: beforeAllHook }, state);
		env.handleRuntimeMessage({ type: "extra", data: { owner: "outer@test.com", tag: "outer" } });
		env.handleTestEvent({ name: "hook_success", hook: beforeAllHook, describeBlock: outerSuite } as any, state);

		// Inner scope (overrides owner)
		env.handleTestEvent({ name: "run_describe_start", describeBlock: innerSuite }, state);
		env.handleTestEvent({ name: "hook_start", hook: beforeAllHook }, state);
		env.handleRuntimeMessage({ type: "extra", data: { owner: "inner@test.com" } });
		env.handleTestEvent({ name: "hook_failure", hook: beforeAllHook, error: new Error("inner fails") } as any, state);

		// test_start records ancestry (both outer + inner scopeIds)
		env.handleTestEvent({ name: "test_start", test }, state);
		env.handleTestEvent({ name: "test_fn_start", test }, state);
		env.handleTestEvent({ name: "test_fn_failure", test }, state);

		env.handleTestEvent({ name: "run_describe_finish", describeBlock: innerSuite }, state);
		env.handleTestEvent({ name: "run_describe_finish", describeBlock: outerSuite }, state);
		env.handleTestEvent({ name: "run_finish" }, state);

		const metadata = consumeTestMetadata("Outer Inner t5");
		expect(metadata?.extra).toEqual({ owner: "inner@test.com", tag: "outer" });
	});
});
