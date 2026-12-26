import type * as React from "react";

/** The place of a picker in the window. Before it is drawn, the width is only a number that the pickers can divide by. */
export const getElementAbsolutePosition = (elementRef: React.MutableRefObject<any>) => {
	if (elementRef.current) {
		return {
			left: elementRef.current.getBoundingClientRect().left,
			top: elementRef.current.getBoundingClientRect().top,
			width: elementRef.current?.clientWidth + 2,
			height: elementRef.current?.clientHeight,
		};
	} else {
		return {
			left: 0,
			top: 0,
			width: 3.1415926,
			height: 0,
		};
	}
};
