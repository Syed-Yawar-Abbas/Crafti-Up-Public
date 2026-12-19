import sys
import ast

class CodeSafetyVerifier(ast.NodeVisitor):
    def __init__(self):
        self.is_safe = True
        self.violations = []

    def visit_Import(self, node):
        for alias in node.names:
            if alias.name in ['os', 'subprocess', 'sys', 'shutil', 'socket', 'pty']:
                self.is_safe = False
                self.violations.append(f"Forbidden import: {alias.name}")
        self.generic_visit(node)

    def visit_ImportFrom(self, node):
        if node.module in ['os', 'subprocess', 'sys', 'shutil', 'socket', 'pty']:
            self.is_safe = False
            self.violations.append(f"Forbidden import from: {node.module}")
        self.generic_visit(node)

    def visit_Call(self, node):
        if isinstance(node.func, ast.Name):
            if node.func.id in ['eval', 'exec', 'open', 'compile']:
                self.is_safe = False
                self.violations.append(f"Forbidden built-in call: {node.func.id}")
        self.generic_visit(node)

def execute_sandbox_code(python_code):
    try:
        tree = ast.parse(python_code)
        verifier = CodeSafetyVerifier()
        verifier.visit(tree)
        if not verifier.is_safe:
            return {"status": "rejected", "errors": verifier.violations}
        
        # Secure execution space
        safe_globals = {"__builtins__": {k: __builtins__[k] for k in ['print', 'range', 'len', 'sum', 'min', 'max', 'str', 'int', 'float', 'list', 'dict']}}
        safe_locals = {}
        exec(python_code, safe_globals, safe_locals)
        return {"status": "success", "output": safe_locals}
    except Exception as e:
        return {"status": "error", "errors": [str(e)]}

if __name__ == '__main__':
    untrusted_code = """
res = sum([x for x in range(10)])
print('The sum is:', res)
"""
    result = execute_sandbox_code(untrusted_code)
    print("Sandbox run result:", result)
